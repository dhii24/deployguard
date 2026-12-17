
import "dotenv/config";
import app from "./app.js";
import { prisma } from "./config/prisma.js";
import { redis } from "./config/redis.js";
import { sessionRedis } from "./config/session.js";
import { createServer } from "node:http";
import { initializeAgentGateway } from "./agent/agent.gateway.js";

const PORT = Number(process.env.PORT ?? 5001);

async function startServer() {
  await prisma.$connect();
  await sessionRedis.connect();

  const server = createServer(app);

  const agentGateway = await initializeAgentGateway(server);

  server.listen(PORT, () => {
    console.log(`DeployGuard API running on port ${PORT}`);
    console.log("Agent WebSocket gateway initialized");
  });

  let shuttingDown = false;

  function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;

    const timeout = setTimeout(() => process.exit(1), 10000);
    timeout.unref();

    agentGateway.close();

    server.close(async () => {
      try {
        await Promise.all([
          prisma.$disconnect(),
          redis.quit(),
          sessionRedis.quit(),
        ]);

        clearTimeout(timeout);
        process.exit(0);
      } catch (error) {
        console.error("Shutdown failed:", error);
        process.exit(1);
      }
    });
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startServer().catch((error) => {
  console.error("Server startup failed:", error);
  process.exit(1);
});
