import { z } from "zod";

import {
  sendAgentCommand,
} from "../../agent/agent.manager.js";

const containerResultSchema = z.object({
  containerId: z.string().regex(/^[a-f0-9]{64}$/),
  name: z.string(),
  imageTag: z.string(),
  imageId: z.string(),
  status: z.literal("running"),
});

const healthResultSchema = z.object({
  containerId: z.string(),
  name: z.string(),
  running: z.literal(true),
  health: z.literal("healthy"),
});

const trafficResultSchema = z.object({
  stableName: z.string(),
  canaryName: z.string(),
  stablePercentage: z.number(),
  canaryPercentage: z.number(),
  status: z.literal("updated"),
});

const allowedImages = new Set([
  "deployguard-demo:v1",
  "deployguard-demo:v2",
  "deployguard-demo:v3",
]);

export function validateDeploymentImage(
  imageTag: string
) {
  if (!allowedImages.has(imageTag)) {
    throw new Error(
      `Image is not approved for deployment: ${imageTag}`
    );
  }
}

export function generateContainerName(
  deploymentId: string
) {
  const id = z.string().uuid().parse(deploymentId);

  return `dg-app-${id}`;
}

export async function launchContainer(
  serverId: string,
  targetId: string,
  deploymentId: string,
  imageTag: string
) {
  validateDeploymentImage(imageTag);

  const name = generateContainerName(deploymentId);

  const result = await sendAgentCommand(
    serverId,
    "CREATE_CONTAINER",
    {
      name,
      imageTag,
      targetId,
      deploymentId,
    },
    300_000
  );

  const container = containerResultSchema.parse(result);

  if (
    container.name !== name ||
    container.imageTag !== imageTag
  ) {
    throw new Error("Unexpected container response");
  }

  return container;
}

export async function verifyContainerHealth(
  serverId: string,
  targetId: string,
  containerId: string
) {
  const result = await sendAgentCommand(
    serverId,
    "WAIT_HEALTHY",
    {
      targetId,
      containerId,
    },
    90_000
  );

  const health = healthResultSchema.parse(result);

  if (health.containerId !== containerId) {
    throw new Error("Unexpected health-check response");
  }

  return health;
}

export async function routeTraffic(
  serverId: string,
  stableName: string,
  canaryName: string,
  canaryPercentage: number
) {
  const result = await sendAgentCommand(
    serverId,
    "UPDATE_TRAFFIC",
    {
      stableName,
      canaryName,
      canaryPercentage,
    },
    30_000
  );

  const traffic = trafficResultSchema.parse(result);

  if (
    traffic.stableName !== stableName ||
    traffic.canaryName !== canaryName ||
    traffic.canaryPercentage !== canaryPercentage ||
    traffic.stablePercentage !== 100 - canaryPercentage
  ) {
    throw new Error("Unexpected traffic response");
  }

  return traffic;
}

export async function destroyContainer(
  serverId: string,
  targetId: string,
  containerId: string
) {
  const payload = {
    targetId,
    containerId,
  };

  await sendAgentCommand(
    serverId,
    "STOP_CONTAINER",
    payload,
    30_000
  );

  await sendAgentCommand(
    serverId,
    "REMOVE_CONTAINER",
    payload,
    30_000
  );
}

export function delay(milliseconds: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}