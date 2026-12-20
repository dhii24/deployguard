import { Router } from "express";

import {
  requireAuth,
} from "../../middleware/auth.middleware.js";

import {
  createPolicy,
  getTargetPolicies,
} from "./policy.controller.js";

const router = Router();

router.use(requireAuth);

router.post("/", createPolicy);

router.get(
  "/target/:targetId",
  getTargetPolicies
);

export default router;