import "dotenv/config";

import { prisma } from "../config/prisma.js";

async function main() {
  const deployments = await prisma.deployment.findMany({
    orderBy: {
      createdAt: "desc",
    },

    select: {
      id: true,
      targetId: true,
      imageTag: true,
      status: true,
      containerId: true,
      containerName: true,
      previousDeploymentId: true,
      createdAt: true,
      completedAt: true,
    },
  });

  console.log("\nDeployment records:");

  console.table(deployments);

  const targets = await prisma.deploymentTarget.findMany({
    select: {
      id: true,
      serverId: true,
      environment: true,
      stableDeploymentId: true,
      server: {
        select: {
          name: true,
          agentStatus: true,
        },
      },
    },
  });

  console.log("\nDeployment targets:");

  console.dir(targets, { depth: null });

  const stages = await prisma.deploymentStage.findMany({
    select: {
      deploymentId: true,
      stageNumber: true,
      trafficPercentage: true,
      status: true,
    },

    orderBy: {
      stageNumber: "asc",
    },
  });

  console.log("\nDeployment stages:");

  console.table(stages);

  const indexes = await prisma.$queryRaw<
    {
      indexname: string;
      indexdef: string;
    }[]
  >`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public'
    AND tablename = 'Deployment'
  `;

  console.log("\nDeployment indexes:");

  console.dir(indexes, { depth: null });
}

main()
  .catch((error: unknown) => {
    console.error("Inspection failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });