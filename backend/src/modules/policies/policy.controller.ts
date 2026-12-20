import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { prisma } from "../../config/prisma.js";

import {
  createPolicySchema,
} from "./policy.schema.js";

export async function createPolicy(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = createPolicySchema.safeParse(req.body);

    if (!result.success) {
      res.status(400).json({
        success: false,
        errors: result.error.flatten(),
      });
      return;
    }

    const userId = req.session.userId!;

    const {
      targetId,
      strategy,
      trafficStages,
      maxErrorRate,
      maxLatencyMs,
      evaluationSeconds,
    } = result.data;

    const policy = await prisma.$transaction(
      async (tx) => {
        const target = await tx.deploymentTarget.findFirst({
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
          },
        });

        if (!target) {
          return null;
        }

        const latestPolicy =
          await tx.deploymentPolicy.findFirst({
            where: {
              targetId,
            },

            orderBy: {
              version: "desc",
            },

            select: {
              version: true,
            },
          });

        const nextVersion =
          (latestPolicy?.version ?? 0) + 1;

        return tx.deploymentPolicy.create({
          data: {
            targetId,
            strategy,
            trafficStages,
            maxErrorRate,
            maxLatencyMs,
            evaluationSeconds,
            version: nextVersion,
          },
        });
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      }
    );

    if (!policy) {
      res.status(404).json({
        success: false,
        message: "Deployment target not found",
      });
      return;
    }

    res.status(201).json({
      success: true,
      data: policy,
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
            "Concurrent policy update detected. Please retry.",
        });
        return;
      }
    }

    next(error);
  }
}

export async function getTargetPolicies(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const targetId = z
      .string()
      .uuid()
      .safeParse(req.params.targetId);

    if (!targetId.success) {
      res.status(400).json({
        success: false,
        message: "Invalid deployment target ID",
      });
      return;
    }

    const userId = req.session.userId!;

    const target = await prisma.deploymentTarget.findFirst({
      where: {
        id: targetId.data,

        project: {
          ownerId: userId,
        },

        server: {
          ownerId: userId,
        },
      },

      select: {
        id: true,

        policies: {
          orderBy: {
            version: "desc",
          },
        },
      },
    });

    if (!target) {
      res.status(404).json({
        success: false,
        message: "Deployment target not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: target.policies,
    });
  } catch (error) {
    next(error);
  }
}