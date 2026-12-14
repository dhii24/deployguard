import { Router } from "express";
import { requireAuth } from "../../middleware/auth.middleware.js";
import {
  createProject,
  getProjects,
  getProject,
  updateProject,
  deleteProject,
} from "./project.controller.js";

const router = Router();

router.use(requireAuth);

router.post("/", createProject);
router.get("/", getProjects);
router.get("/:id", getProject);
router.patch("/:id", updateProject);
router.delete("/:id", deleteProject);

export default router;