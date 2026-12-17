
import type { Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { createServerSchema } from "./server.schema.js";
import {
  generateAgentToken,
  hashAgentToken,
} from "./agent-token.js";
import { disconnectAgent } from "../../agent/agent.manager.js";

const serverSelect = {
  id: true,
  name: true,
  ipAddress: true,
  agentStatus: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ServerSelect;

export async function createServer(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = createServerSchema.safeParse(req.body);

    if (!result.success) {
      res.status(400).json({
        success: false,
        errors: result.error.flatten(),
      });
      return;
    }

    const agentToken = generateAgentToken();

    const server = await prisma.server.create({
      data: {
        ...result.data,
        ownerId: req.session.userId!,
        agentTokenHash: hashAgentToken(agentToken),
      },
      select: serverSelect,
    });

    res.setHeader("Cache-Control", "no-store");

    res.status(201).json({
      success: true,
      data: server,
      agentToken,
      message: "Save this token securely. It is shown only once.",
    });
  } catch (error) {
    next(error);
  }
}

export async function getServers(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const servers = await prisma.server.findMany({
      where: { ownerId: req.session.userId! },
      select: serverSelect,
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, data: servers });
  } catch (error) {
    next(error);
  }
}

export async function getServer(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);

    if (!id.success) {
      res.status(400).json({
        success: false,
        message: "Invalid server ID",
      });
      return;
    }

    const server = await prisma.server.findFirst({
      where: {
        id: id.data,
        ownerId: req.session.userId!,
      },
      select: serverSelect,
    });

    if (!server) {
      res.status(404).json({
        success: false,
        message: "Server not found",
      });
      return;
    }

    res.json({ success: true, data: server });
  } catch (error) {
    next(error);
  }
}

export async function rotateAgentToken(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);

    if (!id.success) {
      res.status(400).json({
        success: false,
        message: "Invalid server ID",
      });
      return;
    }

    const agentToken = generateAgentToken();

    const server = await prisma.server.update({
      where: {
        id: id.data,
        ownerId: req.session.userId!,
      },
      data: {
        agentTokenHash: hashAgentToken(agentToken),
        agentStatus: "OFFLINE",
      },
      select: serverSelect,
    });

    res.setHeader("Cache-Control", "no-store");

    disconnectAgent(server.id);

    res.json({
      success: true,
      data: server,
      agentToken,
      message: "Agent token rotated successfully",
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      res.status(404).json({
        success: false,
        message: "Server not found",
      });
      return;
    }

    next(error);
  }
}

export async function deleteServer(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);

    if (!id.success) {
      res.status(400).json({
        success: false,
        message: "Invalid server ID",
      });
      return;
    }

    await prisma.server.delete({
      where: {
        id: id.data,
        ownerId: req.session.userId!,
      },
    });

    disconnectAgent(id.data);

    res.json({
      success: true,
      message: "Server deleted successfully",
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        res.status(404).json({
          success: false,
          message: "Server not found",
        });
        return;
      }

      if (error.code === "P2003") {
        res.status(409).json({
          success: false,
          message: "Server has deployment targets",
        });
        return;
      }
    }

    next(error);
  }
}
