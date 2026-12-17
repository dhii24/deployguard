
import { getDockerHealth, getContainers } from "./docker.js";

export async function executeCommand(
  action: string,
  _payload: Record<string, unknown>
): Promise<unknown> {
  switch (action) {
    case "PING":
      return {
        message: "PONG",
        timestamp: new Date().toISOString(),
      };

    case "DOCKER_HEALTH":
      return getDockerHealth();

    case "LIST_CONTAINERS":
      return getContainers();

    default:
      throw new Error(`Unsupported command: ${action}`);
  }
}
