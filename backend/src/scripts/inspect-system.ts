import "dotenv/config";

import { prisma } from "../config/prisma.js";

async function main() {
  const [
    users,
    projects,
    servers,
    targets,
    policies,
    deployments,
    stages,
    auditLogs,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.project.count(),
    prisma.server.count(),
    prisma.deploymentTarget.count(),
    prisma.deploymentPolicy.count(),
    prisma.deployment.count(),
    prisma.deploymentStage.count(),
    prisma.auditLog.count(),
  ]);

  console.log("\nDatabase overview:");

  console.table({
    users,
    projects,
    servers,
    targets,
    policies,
    deployments,
    stages,
    auditLogs,
  });

  const database = await prisma.$queryRaw<
    { database_name: string; schema_name: string }[]
  >`
    SELECT
      current_database() AS database_name,
      current_schema() AS schema_name
  `;

  console.log("\nConnected database:");

  console.table(database);

  const serverRecords = await prisma.server.findMany({
    select: {
      id: true,
      name: true,
      agentStatus: true,
      createdAt: true,
    },
  });

  console.log("\nRegistered servers:");

  console.table(serverRecords);

  const projectRecords = await prisma.project.findMany({
    select: {
      id: true,
      name: true,
      createdAt: true,
    },
  });

  console.log("\nExisting projects:");

  console.table(projectRecords);
}

main()
  .catch((error: unknown) => {
    console.error("System inspection failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });