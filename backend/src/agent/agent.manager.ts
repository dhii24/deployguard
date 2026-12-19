
import WebSocket from "ws";
import { randomUUID } from "node:crypto";

export const connectedAgents = new Map<string, WebSocket>();

export function isAgentOnline(serverId: string): boolean {
  return connectedAgents.get(serverId)?.readyState === WebSocket.OPEN;
}

export function disconnectAgent(serverId: string): void {
  const socket = connectedAgents.get(serverId);
  socket?.terminate();
}

export function sendAgentCommand(
  serverId: string,
  action: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 30000
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = connectedAgents.get(serverId);

    if (!socket || socket.readyState !== WebSocket.OPEN) {
      reject(new Error("Deployment agent is offline"));
      return;
    }

    const commandId = randomUUID();

    function cleanup() {
      clearTimeout(timeout);
      socket!.off("message", onMessage);
      socket!.off("close", onClose);
    }

    function onClose() {
      cleanup();
      reject(new Error("Agent disconnected"));
    }

    function onMessage(raw: WebSocket.RawData) {
      try {
        const message = JSON.parse(raw.toString());

        if (
          message.type !== "COMMAND_RESULT" ||
          message.commandId !== commandId
        ) {
          return;
        }

        cleanup();

        if (message.success) {
          resolve(message.data);
        } else {
          reject(new Error(
            String(message.error ?? "Command failed")
          ));
        }
      } catch {
        // Ignore unrelated or malformed messages.
      }
    }

    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Agent command timed out"));
    }, timeoutMs);

    socket.on("message", onMessage);
    socket.once("close", onClose);

    socket.send(JSON.stringify({
      type: "COMMAND",
      commandId,
      action,
      payload,
    }), (error) => {
      if (error) {
        cleanup();
        reject(error);
      }
    });
  });
}
