import type {
  Request,
  Response,
  NextFunction,
} from "express";

import {
  Prisma,
  DeploymentStatus,
} from "@prisma/client";

import { z } from "zod";

import { prisma } from "../../config/prisma.js";

import {
  deploymentQueue,
} from "../../queues/deployment.queue.js";

import {
  isAgentOnline,
} from "../../agent/agent.manager.js";

import {
  deploymentPolicySchema,
} from "../../services/deployment/deployment-policy.js";

import {
  createDeploymentSchema,
} from "./deployment.schema.js";

const activeStatuses: DeploymentStatus[] = [
  DeploymentStatus.PENDING,
  DeploymentStatus.PREPARING,
  DeploymentStatus.DEPLOYING,
  DeploymentStatus.ANALYZING,
  DeploymentStatus.ROLLING_BACK,
];

export async function createDeployment(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = createDeploymentSchema.safeParse(req.body);

    if (!result.success) {
      res.status(400).json({
        success: false,
        errors: result.error.flatten(),
      });
      return;
    }

    const { targetId, imageTag } = result.data;

    const userId = req.session.userId!;

    const target = await prisma.deploymentTarget.findFirst({
      where: {
        id: targetId,

        project: {
          ownerId: userId,
        },

        server: {
          ownerId: userId,
        },
      },

      select: {
        id: true,
        serverId: true,
      },
    });

    if (!target) {
      res.status(404).json({
        success: false,
        message: "Deployment target not found",
      });
      return;
    }

    if (!process.env.DEPLOYMENT_TARGET_ID) {
      res.status(503).json({
        success: false,
        message: "Deployment runtime is not configured",
      });
      return;
    }

    if (targetId !== process.env.DEPLOYMENT_TARGET_ID) {
      res.status(409).json({
        success: false,
        message:
          "This target is not configured for the current runtime",
      });
      return;
    }

    if (!isAgentOnline(target.serverId)) {
      res.status(503).json({
        success: false,
        message: "Deployment agent is offline",
      });
      return;
    }

    const outcome = await prisma.$transaction(
      async (tx) => {
        const currentTarget =
          await tx.deploymentTarget.findFirst({
            where: {
              id: targetId,

              project: {
                ownerId: userId,
              },

              server: {
                ownerId: userId,
              },
            },

            select: {
              id: true,
              projectId: true,
              serverId: true,
              stableDeploymentId: true,

              policies: {
                orderBy: {
                  version: "desc",
                },
                take: 1,
              },
            },
          });

        if (!currentTarget) {
          return {
            kind: "TARGET_NOT_FOUND" as const,
          };
        }

        const activeDeployment =
          await tx.deployment.findFirst({
            where: {
              targetId,

              status: {
                in: activeStatuses,
              },
            },

            select: {
              id: true,
              status: true,
            },
          });

        if (activeDeployment) {
          return {
            kind: "ACTIVE_DEPLOYMENT" as const,
            deployment: activeDeployment,
          };
        }

        const policy = currentTarget.policies[0];

        if (!policy) {
          return {
            kind: "POLICY_NOT_FOUND" as const,
          };
        }

        const snapshotResult =
          deploymentPolicySchema.safeParse({
            policyId: policy.id,
            version: policy.version,
            strategy: policy.strategy,
            trafficStages: policy.trafficStages,
            maxErrorRate: policy.maxErrorRate,
            maxLatencyMs: policy.maxLatencyMs,
            evaluationSeconds: policy.evaluationSeconds,
          });

        if (!snapshotResult.success) {
          return {
            kind: "INVALID_POLICY" as const,
          };
        }

        const policySnapshot = snapshotResult.data;

        const isBootstrap =
          currentTarget.stableDeploymentId === null;

        const trafficStages = isBootstrap
          ? [100]
          : policySnapshot.trafficStages;

        const deployment = await tx.deployment.create({
          data: {
            targetId,
            imageTag,

            status: DeploymentStatus.PENDING,

            policySnapshot,

            previousDeploymentId:
              currentTarget.stableDeploymentId,

            stages: {
              create: trafficStages.map(
                (percentage, index) => ({
                  stageNumber: index + 1,
                  trafficPercentage: percentage,
                  status: "PENDING",
                })
              ),
            },
          },

          include: {
            stages: {
              orderBy: {
                stageNumber: "asc",
              },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: userId,

            projectId: currentTarget.projectId,

            deploymentId: deployment.id,

            action: "DEPLOYMENT_CREATED",

            description:
              `Created deployment for ${imageTag} ` +
              `using policy version ${policy.version}`,
          },
        });

        return {
          kind: "CREATED" as const,
          deployment,
          isBootstrap,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      }
    );

    if (outcome.kind === "TARGET_NOT_FOUND") {
      res.status(404).json({
        success: false,
        message: "Deployment target not found",
      });
      return;
    }

    if (outcome.kind === "ACTIVE_DEPLOYMENT") {
      res.status(409).json({
        success: false,
        message:
          "An active deployment already exists for this target",

        data: outcome.deployment,
      });
      return;
    }

    if (outcome.kind === "POLICY_NOT_FOUND") {
      res.status(409).json({
        success: false,
        message:
          "Create a deployment policy before deploying",
      });
      return;
    }

    if (outcome.kind === "INVALID_POLICY") {
      res.status(409).json({
        success: false,
        message: "Stored deployment policy is invalid",
      });
      return;
    }

    const { deployment, isBootstrap } = outcome;

    try {
      await deploymentQueue.add(
        "deploy",
        {
          deploymentId: deployment.id,
          targetId,
          imageTag,
        },
        {
          jobId: deployment.id,
        }
      );
    } catch (queueError) {
      console.error(
        "Deployment queue submission failed:",
        queueError
      );

      res.status(503).json({
        success: false,

        message:
          "Deployment was recorded but queue submission " +
          "could not be confirmed",

        data: {
          deploymentId: deployment.id,
          status: deployment.status,
        },
      });

      return;
    }

    res.status(202).json({
      success: true,

      message: "Deployment queued successfully",

      data: {
        ...deployment,
        isBootstrap,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (
        error.code === "P2002" ||
        error.code === "P2034"
      ) {
        res.status(409).json({
          success: false,
          message:
            "A concurrent deployment request was detected",
        });
        return;
      }
    }

    next(error);
  }
}

export async function getDeployments(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const userId = req.session.userId!;

    const deployments = await prisma.deployment.findMany({
      where: {
        target: {
          project: {
            ownerId: userId,
          },

          server: {
            ownerId: userId,
          },
        },
      },

      select: {
        id: true,
        targetId: true,
        imageTag: true,
        status: true,
        createdAt: true,
        startedAt: true,
        completedAt: true,
        failureReason: true,
        previousDeploymentId: true,

        target: {
          select: {
            environment: true,

            project: {
              select: {
                id: true,
                name: true,
              },
            },

            server: {
              select: {
                id: true,
                name: true,
                agentStatus: true,
              },
            },
          },
        },
      },

      orderBy: {
        createdAt: "desc",
      },

      take: 100,
    });

    res.status(200).json({
      success: true,
      data: deployments,
    });
  } catch (error) {
    next(error);
  }
}

export async function getDeployment(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);

    if (!id.success) {
      res.status(400).json({
        success: false,
        message: "Invalid deployment ID",
      });
      return;
    }

    const userId = req.session.userId!;

    const deployment = await prisma.deployment.findFirst({
      where: {
        id: id.data,

        target: {
          project: {
            ownerId: userId,
          },

          server: {
            ownerId: userId,
          },
        },
      },

      include: {
        stages: {
          orderBy: {
            stageNumber: "asc",
          },
        },

        target: {
          select: {
            id: true,
            environment: true,
            stableDeploymentId: true,

            project: {
              select: {
                id: true,
                name: true,
              },
            },

            server: {
              select: {
                id: true,
                name: true,
                agentStatus: true,
              },
            },
          },
        },

        auditLogs: {
          orderBy: {
            createdAt: "asc",
          },

          select: {
            id: true,
            action: true,
            description: true,
            createdAt: true,
          },
        },
      },
    });

    if (!deployment) {
      res.status(404).json({
        success: false,
        message: "Deployment not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: deployment,
    });
  } catch (error) {
    next(error);
  }
}