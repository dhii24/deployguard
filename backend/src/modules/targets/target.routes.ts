import { Router } from "express";

import {
  requireAuth,
} from "../../middleware/auth.middleware.js";

import {
  createTarget,
  getTargets,
  getTarget,
} from "./target.controller.js";

const router = Router();

router.use(requireAuth);

router.post("/", createTarget);

router.get("/", getTargets);

router.get("/:id", getTarget);

export default router;