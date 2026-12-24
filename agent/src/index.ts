
import "dotenv/config";
import { startDiscovery } from "./prometheus.js";
import WebSocket from "ws";
import { z } from "zod";
import { executeCommand } from "./commands.js";

const config = z.object({
  CONTROL_PLANE_URL: z.string().url(),
  SERVER_ID: z.string().uuid(),
  AGENT_TOKEN: z.string().regex(/^[a-f0-9]{64}$/),
}).parse(process.env);

const commandSchema = z.object({
  type: z.literal("COMMAND"),
  commandId: z.string().uuid(),
  action: z.string(),
  payload: z.record(z.string(), z.unknown()),
});

let socket: WebSocket | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let shuttingDown = false;
let reconnectDelay = 1000;

function connect() {
  if (shuttingDown) return;

  const ws = new WebSocket(config.CONTROL_PLANE_URL, {
    headers: {
      "x-server-id": config.SERVER_ID,
      Authorization: `Bearer ${config.AGENT_TOKEN}`,
    },
    handshakeTimeout: 10000,
    maxPayload: 1024 * 1024,
  });

  socket = ws;

  ws.on("open", () => {
    console.log("WebSocket connection established");
  });

  ws.on("message", async (raw) => {
    try {
      const message = JSON.parse(raw.toString());

      if (message.type === "CONNECTED") {
        reconnectDelay = 1000;
        console.log("Agent authenticated successfully");
        return;
      }

      const result = commandSchema.safeParse(message);

      if (!result.success) return;

      const { commandId, action, payload } = result.data;

      console.log(`Executing command: ${action}`);

      try {
        const data = await executeCommand(action, payload);

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "COMMAND_RESULT",
            commandId,
            success: true,
            data,
          }));
        }
      } catch (error) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "COMMAND_RESULT",
            commandId,
            success: false,
            error: error instanceof Error
              ? error.message
              : "Command execution failed",
          }));
        }
      }
    } catch (error) {
      console.error("Message processing failed:", error);
    }
  });

  ws.on("error", (error) => {
    console.error("WebSocket error:", error.message);
  });

  ws.on("close", () => {
    if (shuttingDown) return;

    console.log(
      `Disconnected. Reconnecting in ${reconnectDelay}ms`
    );

    reconnectTimer = setTimeout(connect, reconnectDelay);

    reconnectDelay = Math.min(reconnectDelay * 2, 30000);
  });
}

function shutdown() {
  shuttingDown = true;

  clearTimeout(reconnectTimer);
  socket?.terminate();

  console.log("Deployment agent stopped");
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

console.log("DeployGuard Agent starting...");

startDiscovery();
connect();
