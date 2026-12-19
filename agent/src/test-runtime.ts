
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { executeCommand } from "./commands.js";

async function main() {
  const targetId = randomUUID();

  console.log("Creating stable container...");

  const stable = await executeCommand(
    "CREATE_CONTAINER",
    {
      name: "dg-demo-stable",
      imageTag: "deployguard-demo:v1",
      targetId,
      deploymentId: randomUUID(),
    }
  ) as { containerId: string };

  console.log("Stable container:", stable);

  console.log("Creating canary container...");

  const canary = await executeCommand(
    "CREATE_CONTAINER",
    {
      name: "dg-demo-canary",
      imageTag: "deployguard-demo:v2",
      targetId,
      deploymentId: randomUUID(),
    }
  ) as { containerId: string };

  console.log("Canary container:", canary);

  await Promise.all([
    executeCommand("WAIT_HEALTHY", {
      containerId: stable.containerId,
      targetId,
    }),

    executeCommand("WAIT_HEALTHY", {
      containerId: canary.containerId,
      targetId,
    }),
  ]);

  console.log("Both containers are healthy");

  for (const percentage of [0, 5, 25, 50, 100]) {
    const result = await executeCommand(
      "UPDATE_TRAFFIC",
      {
        stableName: "dg-demo-stable",
        canaryName: "dg-demo-canary",
        canaryPercentage: percentage,
      }
    );

    console.log("Traffic updated:", result);

    // Give Nginx time to start its new workers.
    await new Promise<void>((resolve) =>
      setTimeout(resolve, 1000)
    );

    const counts: Record<string, number> = {};

    for (let i = 0; i < 100; i++) {
      const response = await fetch(
        "http://localhost:8082/",
        { signal: AbortSignal.timeout(15000) }
      );

      if (!response.ok) {
        throw new Error(`Unexpected HTTP ${response.status}`);
      }

      const data = await response.json() as {
        version: string;
      };

      counts[data.version] =
        (counts[data.version] || 0) + 1;
    }

    console.log("Request distribution:", counts);
  }

  // Restore traffic to the stable version.
  await executeCommand("UPDATE_TRAFFIC", {
    stableName: "dg-demo-stable",
    canaryName: "dg-demo-canary",
    canaryPercentage: 0,
  });

  await new Promise<void>((resolve) =>
    setTimeout(resolve, 1000)
  );

  await executeCommand("STOP_CONTAINER", {
    containerId: canary.containerId,
    targetId,
  });

  await executeCommand("REMOVE_CONTAINER", {
    containerId: canary.containerId,
    targetId,
  });

  console.log("Canary container removed");
  console.log("Stable container remains running");
  console.log("Test target ID:", targetId);
  console.log("Runtime test completed successfully");
}

main().catch((error) => {
  console.error("Runtime test failed:", error);
  process.exitCode = 1;
});
