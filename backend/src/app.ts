
import express, { type Request, type Response } from "express";
import { prisma } from "./config/prisma.js";
import { redis } from "./config/redis.js";
import cors from "cors";
import { sessionMiddleware } from "./config/session.js";
import authRoutes from "./modules/auth/auth.routes.js";
import type { NextFunction } from "express";
import projectRoutes from "./modules/projects/project.routes.js";
import serverRoutes from "./modules/servers/server.routes.js";
import agentRoutes from "./agent/agent.routes.js";
import targetRoutes from "./modules/targets/target.routes.js";
import policyRoutes from "./modules/policies/policy.routes.js";
import deploymentRoutes from "./modules/deployments/deployment.routes.js";

const app = express();

app.use(cors({
  origin: process.env.FRONTEND_URL ?? "http://localhost:5173",
  credentials: true,
}));

app.use(express.json());

app.use(sessionMiddleware);

app.use("/api/v1/auth", authRoutes);

app.get("/api/v1/health", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    service: "deployguard-api",
    status: "healthy",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/v1/health/database", async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    res.status(200).json({
      success: true,
      service: "postgresql",
      status: "healthy",
    });
  } catch (error) {
    console.error("Database health check failed:", error);

    res.status(503).json({
      success: false,
      service: "postgresql",
      status: "unavailable",
    });
  }
});

app.get("/api/v1/health/redis", async (_req: Request, res: Response) => {
  try {
    await redis.ping();

    res.status(200).json({
      success: true,
      service: "redis",
      status: "healthy",
    });
  } catch (error) {
    console.error("Redis health check failed:", error);

    res.status(503).json({
      success: false,
      service: "redis",
      status: "unavailable",
    });
  }
});

app.get("/api/v1/ready", async (_req: Request, res: Response) => {
  const [database, cache] = await Promise.allSettled([
    prisma.$queryRaw`SELECT 1`,
    redis.ping(),
  ]);

  const services = {
    database:
      database.status === "fulfilled" ? "healthy" : "unavailable",
    redis:
      cache.status === "fulfilled" ? "healthy" : "unavailable",
  };

  const isReady =
    services.database === "healthy" &&
    services.redis === "healthy";

  res.status(isReady ? 200 : 503).json({
    success: isReady,
    status: isReady ? "ready" : "not_ready",
    services,
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/v1/projects", projectRoutes);
app.use("/api/v1/servers", serverRoutes);
app.use("/api/v1/agents", agentRoutes);
app.use("/api/v1/targets", targetRoutes);
app.use("/api/v1/policies", policyRoutes);
app.use("/api/v1/deployments", deploymentRoutes);

app.use((
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  console.error(error);

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
});

export default app;
