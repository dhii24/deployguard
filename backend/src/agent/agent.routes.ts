
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  isAgentOnline,
  sendAgentCommand,
} from "./agent.manager.js";

const router = Router();

router.use(requireAuth);

router.get("/:serverId/diagnostics", async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.serverId);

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
      select: { id: true },
    });

    if (!server) {
      res.status(404).json({
        success: false,
        message: "Server not found",
      });
      return;
    }

    if (!isAgentOnline(server.id)) {
      res.status(503).json({
        success: false,
        message: "Agent is offline",
      });
      return;
    }

    try {
      const [ping, docker, containers] = await Promise.all([
        sendAgentCommand(server.id, "PING"),
        sendAgentCommand(server.id, "DOCKER_HEALTH"),
        sendAgentCommand(server.id, "LIST_CONTAINERS"),
      ]);

      res.json({
        success: true,
        data: {
          serverId: server.id,
          agentStatus: "ONLINE",
          ping,
          docker,
          containers,
        },
      });
    } catch (error) {
      console.error("Agent diagnostics failed:", error);

      res.status(503).json({
        success: false,
        message: "Agent diagnostics failed",
      });
    }
  } catch (error) {
    next(error);
  }
});

export default router;
