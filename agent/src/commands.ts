
import { z } from "zod";

import {
  getDockerHealth,
  getContainers,
  ensureImage,
  createAppContainer,
  inspectAppContainer,
  waitForHealthy,
  stopAppContainer,
  removeAppContainer,
} from "./docker.js";

import { updateTraffic } from "./nginx.js";

const imageSchema = z.string()
  .min(1)
  .max(255)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/@-]*$/);

const nameSchema = z.string()
  .max(128)
  .regex(/^dg-[a-zA-Z0-9_-]+$/);

const containerSchema = z.object({
  containerId: z.string().regex(/^[a-f0-9]{64}$/),
  targetId: z.string().uuid(),
});

const createContainerSchema = z.object({
  name: nameSchema,
  imageTag: imageSchema,
  targetId: z.string().uuid(),
  deploymentId: z.string().uuid(),
});

const trafficSchema = z.object({
  stableName: nameSchema,
  canaryName: nameSchema,
  canaryPercentage: z.number().int().min(0).max(100),
});

export async function executeCommand(
  action: string,
  payload: Record<string, unknown>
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

    case "ENSURE_IMAGE": {
      const imageTag = imageSchema.parse(payload.imageTag);
      return ensureImage(imageTag);
    }

    case "CREATE_CONTAINER": {
      const data = createContainerSchema.parse(payload);

      return createAppContainer(
        data.name,
        data.imageTag,
        data.targetId,
        data.deploymentId
      );
    }

    case "INSPECT_CONTAINER": {
      const data = containerSchema.parse(payload);

      return inspectAppContainer(
        data.containerId,
        data.targetId
      );
    }

    case "WAIT_HEALTHY": {
      const data = containerSchema.parse(payload);

      return waitForHealthy(
        data.containerId,
        data.targetId
      );
    }

    case "STOP_CONTAINER": {
      const data = containerSchema.parse(payload);

      return stopAppContainer(
        data.containerId,
        data.targetId
      );
    }

    case "REMOVE_CONTAINER": {
      const data = containerSchema.parse(payload);

      return removeAppContainer(
        data.containerId,
        data.targetId
      );
    }

    case "UPDATE_TRAFFIC": {
      const data = trafficSchema.parse(payload);

      return updateTraffic(
        data.stableName,
        data.canaryName,
        data.canaryPercentage
      );
    }

    default:
      throw new Error(`Unsupported command: ${action}`);
  }
}
