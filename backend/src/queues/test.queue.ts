
import "dotenv/config";
import { deploymentQueue } from "./deployment.queue.js";

async function testQueue() {
  try {
    await deploymentQueue.waitUntilReady();

    const job = await deploymentQueue.add("deploy", {
      deploymentId: "test-deployment-001",
      targetId: "test-target-001",
      imageTag: "nginx:alpine",
    });

    console.log("Job added:", job.id);
  } finally {
    await deploymentQueue.close();
  }
}

testQueue().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
