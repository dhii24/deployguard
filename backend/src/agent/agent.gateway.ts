
import type { Server } from "node:http";
import WebSocket, { WebSocketServer } from "ws";
import { prisma } from "../config/prisma.js";
import { hashAgentToken } from "../modules/servers/agent-token.js";
import { connectedAgents } from "./agent.manager.js";

export async function initializeAgentGateway(
  server: Server
) {
  await prisma.server.updateMany({
    data: { agentStatus: "OFFLINE" },
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 1024 * 1024,
  });

  const alive = new WeakMap<WebSocket, boolean>();

  server.on("upgrade", async (req, socket, head) => {
    const onError = () => socket.destroy();
    socket.on("error", onError);

    try {
      if (req.url !== "/agent") {
        socket.destroy();
        return;
      }

      const serverId = req.headers["x-server-id"];
      const authorization = req.headers.authorization;

      if (
        typeof serverId !== "string" ||
        !authorization?.startsWith("Bearer ")
      ) {
        socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
        return;
      }

      const token = authorization.slice(7);

      const registeredServer = await prisma.server.findFirst({
        where: {
          id: serverId,
          agentTokenHash: hashAgentToken(token),
        },
        select: { id: true },
      });

      if (!registeredServer) {
        socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
        return;
      }

      socket.removeListener("error", onError);

      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.on("error", console.error);

        const previous = connectedAgents.get(serverId);

        connectedAgents.set(serverId, ws);
        previous?.terminate();

        alive.set(ws, true);

        ws.on("pong", () => {
          alive.set(ws, true);
        });

        ws.on("close", () => {
          if (connectedAgents.get(serverId) !== ws) return;

          connectedAgents.delete(serverId);

          void prisma.server.updateMany({
            where: { id: serverId },
            data: { agentStatus: "OFFLINE" },
          }).catch(console.error);

          console.log(`Agent disconnected: ${serverId}`);
        });

        void prisma.server.updateMany({
          where: {
            id: serverId,
            agentTokenHash: hashAgentToken(token),
          },
          data: { agentStatus: "ONLINE" },
        }).then((result) => {
          if (
            result.count !== 1 ||
            connectedAgents.get(serverId) !== ws ||
            ws.readyState !== WebSocket.OPEN
          ) {
            ws.terminate();
            return;
          }

          ws.send(JSON.stringify({
            type: "CONNECTED",
            serverId,
          }));

          console.log(`Agent connected: ${serverId}`);
        }).catch((error) => {
          console.error(error);
          ws.terminate();
        });
      });
    } catch (error) {
      console.error("Agent authentication failed:", error);
      socket.destroy();
    }
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }

      alive.set(ws, false);
      ws.ping();
    }
  }, 15000);

  return {
    close() {
      clearInterval(heartbeat);

      for (const ws of wss.clients) {
        ws.terminate();
      }

      wss.close();
    },
  };
}
