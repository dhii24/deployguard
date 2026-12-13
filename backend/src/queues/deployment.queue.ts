
import { Queue } from "bullmq";
import { redisOptions } from "../config/redis.options.js";

export type DeploymentJobData = {
  deploymentId: string;
  targetId: string;
  imageTag: string;
};

export const deploymentQueue = new Queue<DeploymentJobData>(
  "deployments",
  {
    connection: {
      ...redisOptions,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    },
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: 100,
      removeOnFail: 500,
    },
  }
);
