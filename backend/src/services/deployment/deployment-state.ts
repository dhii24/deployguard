import {
  DeploymentStatus,
} from "@prisma/client";

import {
  prisma,
} from "../../config/prisma.js";

const allowedTransitions: Record<
  DeploymentStatus,
  readonly DeploymentStatus[]
> = {
  PENDING: [
    "PREPARING",
    "FAILED",
  ],

  PREPARING: [
    "DEPLOYING",
    "FAILED",
  ],

  DEPLOYING: [
    "ANALYZING",
    "FAILED",
    "ROLLING_BACK",
  ],

  ANALYZING: [
    "SUCCEEDED",
    "ROLLING_BACK",
    "FAILED",
  ],

  ROLLING_BACK: [
    "ROLLED_BACK",
    "FAILED",
  ],

  SUCCEEDED: [],

  FAILED: [],

  ROLLED_BACK: [],
};

export async function transitionDeployment(
  deploymentId: string,
  from: DeploymentStatus,
  to: DeploymentStatus,
  failureReason?: string
) {
  if (!allowedTransitions[from].includes(to)) {
    throw new Error(
      `Invalid transition: ${from} -> ${to}`
    );
  }

  const terminal =
    to === "SUCCEEDED" ||
    to === "FAILED" ||
    to === "ROLLED_BACK";

  const result = await prisma.deployment.updateMany({
    where: {
      id: deploymentId,
      status: from,
    },

    data: {
      status: to,

      ...(to === "PREPARING"
        ? { startedAt: new Date() }
        : {}),

      ...(terminal
        ? { completedAt: new Date() }
        : {}),

      ...(failureReason !== undefined
        ? { failureReason }
        : {}),
    },
  });

  if (result.count !== 1) {
    throw new Error(
      `Deployment ${deploymentId} is no longer ${from}`
    );
  }

  console.log(
    `[Deployment ${deploymentId}] ${from} -> ${to}`
  );
}