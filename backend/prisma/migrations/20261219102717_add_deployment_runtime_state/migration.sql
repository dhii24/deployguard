/*
  Warnings:

  - A unique constraint covering the columns `[stableDeploymentId]` on the table `DeploymentTarget` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Deployment" ADD COLUMN     "containerId" TEXT,
ADD COLUMN     "containerName" TEXT;

-- AlterTable
ALTER TABLE "DeploymentTarget" ADD COLUMN     "stableDeploymentId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "DeploymentTarget_stableDeploymentId_key" ON "DeploymentTarget"("stableDeploymentId");

-- AddForeignKey
ALTER TABLE "DeploymentTarget" ADD CONSTRAINT "DeploymentTarget_stableDeploymentId_fkey" FOREIGN KEY ("stableDeploymentId") REFERENCES "Deployment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
