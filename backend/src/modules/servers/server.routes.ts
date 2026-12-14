import { Router } from "express";
import { requireAuth } from "../../middleware/auth.middleware.js";
import {
  createServer,
  getServers,
  getServer,
  rotateAgentToken,
  deleteServer,
} from "./server.controller.js";

const router = Router();

router.use(requireAuth);

router.post("/", createServer);
router.get("/", getServers);
router.get("/:id", getServer);
router.post("/:id/rotate-token", rotateAgentToken);
router.delete("/:id", deleteServer);

export default router;