import { Router } from "express";

import {
  requireAuth,
} from "../../middleware/auth.middleware.js";

import {
  createDeployment,
  getDeployments,
  getDeployment,
} from "./deployment.controller.js";

const router = Router();

router.use(requireAuth);

router.post("/", createDeployment);

router.get("/", getDeployments);

router.get("/:id", getDeployment);

export default router;