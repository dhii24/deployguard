
import "dotenv/config";
import app from "./app.js";
import { prisma } from "./config/prisma.js";
import { redis } from "./config/redis.js";

const PORT = Number(process.env.PORT ?? 5000);

const server = app.listen(PORT, () => {
  console.log(`DeployGuard API running on http://localhost:${PORT}`);
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}. Shutting down...`);

  server.close(async () => {
    try {
      await Promise.all([
        prisma.$disconnect(),
        redis.quit(),
      ]);
      console.log("Database disconnected.");
      process.exit(0);
    } catch (error) {
      console.error("Shutdown failed:", error);
      process.exit(1);
    }
  });
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
