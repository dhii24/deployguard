
import type { Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import {
  createProjectSchema,
  updateProjectSchema,
} from "./project.schema.js";

export async function createProject(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = createProjectSchema.safeParse(req.body);

    if (!result.success) {
      res.status(400).json({
        success: false,
        errors: result.error.flatten(),
      });
      return;
    }

    const project = await prisma.project.create({
      data: {
        ...result.data,
        ownerId: req.session.userId!,
      },
    });

    res.status(201).json({
      success: true,
      data: project,
    });
  } catch (error) {
    next(error);
  }
}

export async function getProjects(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const projects = await prisma.project.findMany({
      where: { ownerId: req.session.userId! },
      orderBy: { createdAt: "desc" },
    });

    res.json({
      success: true,
      data: projects,
    });
  } catch (error) {
    next(error);
  }
}

export async function getProject(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);

    if (!id.success) {
      res.status(400).json({
        success: false,
        message: "Invalid project ID",
      });
      return;
    }

    const project = await prisma.project.findFirst({
      where: {
        id: id.data,
        ownerId: req.session.userId!,
      },
    });

    if (!project) {
      res.status(404).json({
        success: false,
        message: "Project not found",
      });
      return;
    }

    res.json({ success: true, data: project });
  } catch (error) {
    next(error);
  }
}

export async function updateProject(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    const result = updateProjectSchema.safeParse(req.body);

    if (!id.success || !result.success) {
      res.status(400).json({
        success: false,
        message: "Invalid project ID or update data",
      });
      return;
    }

    const project = await prisma.project.update({
      where: {
        id: id.data,
        ownerId: req.session.userId!,
      },
      data: result.data,
    });

    res.json({ success: true, data: project });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      res.status(404).json({
        success: false,
        message: "Project not found",
      });
      return;
    }

    next(error);
  }
}

export async function deleteProject(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);

    if (!id.success) {
      res.status(400).json({
        success: false,
        message: "Invalid project ID",
      });
      return;
    }

    await prisma.project.delete({
      where: {
        id: id.data,
        ownerId: req.session.userId!,
      },
    });

    res.json({
      success: true,
      message: "Project deleted successfully",
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        res.status(404).json({
          success: false,
          message: "Project not found",
        });
        return;
      }

      if (error.code === "P2003") {
        res.status(409).json({
          success: false,
          message: "Project has dependent resources",
        });
        return;
      }
    }

    next(error);
  }
}
