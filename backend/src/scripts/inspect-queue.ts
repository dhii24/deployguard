import "dotenv/config";

import { deploymentQueue } from "../queues/deployment.queue.js";

async function main() {
  const counts = await deploymentQueue.getJobCounts(
    "waiting",
    "active",
    "completed",
    "failed",
    "delayed",
    "prioritized"
  );

  const isPaused = await deploymentQueue.isPaused();

  console.log("\nQueue statistics:");
  console.table(counts);

  console.log("\nQueue paused:", isPaused);

  const jobs = await deploymentQueue.getJobs(
    [
      "waiting",
      "active",
      "delayed",
      "failed",
      "prioritized",
    ],
    0,
    99
  );

  console.log("\nDeployment jobs:");

  for (const job of jobs) {
    console.log({
      jobId: job.id,
      deploymentId: job.data.deploymentId,
      targetId: job.data.targetId,
      imageTag: job.data.imageTag,
      state: await job.getState(),
      failedReason: job.failedReason,
    });
  }
}

main()
  .catch((error: unknown) => {
    console.error("Queue inspection failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await deploymentQueue.close();
  });