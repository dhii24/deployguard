
import "dotenv/config";
import { Worker } from "bullmq";
import { redisOptions } from "../config/redis.options.js";
import type { DeploymentJobData } from "../queues/deployment.queue.js";

const worker = new Worker<DeploymentJobData>(
  "deployments",
  async (job) => {
    console.log("Processing deployment:", job.data);

    await job.updateProgress(25);

    await new Promise((resolve) => setTimeout(resolve, 3000));

    await job.updateProgress(100);

    return {
      deploymentId: job.data.deploymentId,
      simulated: true,
    };
  },
  {
    connection: {
      ...redisOptions,
      maxRetriesPerRequest: null,
    },
    concurrency: 1,
  }
);

worker.on("completed", (job) => {
  console.log(`Job ${job.id} completed`);
});

worker.on("failed", (job, error) => {
  console.error(`Job ${job?.id} failed:`, error.message);
});

worker.on("error", (error) => {
  console.error("Worker error:", error.message);
});

async function shutdown() {
  await worker.close();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

console.log("Deployment worker started");
