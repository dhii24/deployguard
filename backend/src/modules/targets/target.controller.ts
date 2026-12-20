import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { prisma } from "../../config/prisma.js";
import { createTargetSchema } from "./target.schema.js";

export async function createTarget(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = createTargetSchema.safeParse(req.body);

    if (!result.success) {
      res.status(400).json({
        success: false,
        errors: result.error.flatten(),
      });
      return;
    }

    const { projectId, serverId, environment } = result.data;

    const userId = req.session.userId!;

    const [project, server] = await Promise.all([
      prisma.project.findFirst({
        where: {
          id: projectId,
          ownerId: userId,
        },
        select: {
          id: true,
        },
      }),

      prisma.server.findFirst({
        where: {
          id: serverId,
          ownerId: userId,
        },
        select: {
          id: true,
        },
      }),
    ]);

    if (!project) {
      res.status(404).json({
        success: false,
        message: "Project not found",
      });
      return;
    }

    if (!server) {
      res.status(404).json({
        success: false,
        message: "Server not found",
      });
      return;
    }

    const target = await prisma.deploymentTarget.create({
      data: {
        projectId,
        serverId,
        environment,
      },
    });

    res.status(201).json({
      success: true,
      data: target,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        res.status(409).json({
          success: false,
          message: "Deployment target already exists",
        });
        return;
      }

      if (error.code === "P2003") {
        res.status(404).json({
          success: false,
          message: "Project or server no longer exists",
        });
        return;
      }
    }

    next(error);
  }
}

export async function getTargets(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const userId = req.session.userId!;

    const targets = await prisma.deploymentTarget.findMany({
      where: {
        project: {
          ownerId: userId,
        },
        server: {
          ownerId: userId,
        },
      },

      include: {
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

      orderBy: {
        createdAt: "desc",
      },
    });

    res.status(200).json({
      success: true,
      data: targets,
    });
  } catch (error) {
    next(error);
  }
}

export async function getTarget(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);

    if (!id.success) {
      res.status(400).json({
        success: false,
        message: "Invalid target ID",
      });
      return;
    }

    const userId = req.session.userId!;

    const target = await prisma.deploymentTarget.findFirst({
      where: {
        id: id.data,

        project: {
          ownerId: userId,
        },

        server: {
          ownerId: userId,
        },
      },

      include: {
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

        policies: {
          orderBy: {
            version: "desc",
          },
          take: 1,
        },

        stableDeployment: {
          select: {
            id: true,
            imageTag: true,
            status: true,
            completedAt: true,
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
      data: target,
    });
  } catch (error) {
    next(error);
  }
}