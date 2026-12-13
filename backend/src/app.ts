
import express, { type Request, type Response } from "express";
import { prisma } from "./config/prisma.js";
import { redis } from "./config/redis.js";
import cors from "cors";

const app = express();

app.use(cors());
app.use(express.json());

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

export default app;
