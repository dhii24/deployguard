import { prisma } from "../../config/prisma.js";
import { isAgentOnline } from "../../agent/agent.manager.js";
import type { DeploymentJobData } from "../../queues/deployment.queue.js";
import { deploymentPolicySchema } from "./deployment-policy.js";
import { transitionDeployment } from "./deployment-state.js";
import {
  delay,
  launchContainer,
  verifyContainerHealth,
  routeTraffic,
  validateDeploymentImage,
} from "./deployment-runtime.js";
import { confirmRoute, rollback } from "./deployment-rollback.js";
import { evaluateStage, waitForMonitoring } from "../monitoring/metrics-evaluator.js";

export async function runDeployment(job: DeploymentJobData) {
  const id = job.deploymentId;

  const d = await prisma.deployment.findUniqueOrThrow({
    where: { id },
    include: { target: true, stages: { orderBy: { stageNumber: "asc" } } },
  });

  if (
    d.status !== "PENDING" ||
    d.targetId !== process.env.DEPLOYMENT_TARGET_ID ||
    job.targetId !== d.targetId ||
    job.imageTag !== d.imageTag
  )
    throw new Error("Unexpected job or deployment state; inspect manually");

  const server = d.target.serverId;
  await transitionDeployment(id, "PENDING", "PREPARING");

  let routed = false,
    promotionStarted = false;
  try {
    validateDeploymentImage(d.imageTag);

    const policy = deploymentPolicySchema.parse(d.policySnapshot);

    if (d.previousDeploymentId !== d.target.stableDeploymentId)
      throw new Error("Stale stable reference");

    const old = d.previousDeploymentId
      ? await prisma.deployment.findFirstOrThrow({
          where: {
            id: d.previousDeploymentId,
            targetId: d.targetId,
            status: "SUCCEEDED",
          },
        })
      : null;

    const expected = old ? policy.trafficStages : [100];
    if (
      expected.length !== d.stages.length ||
      d.stages.some(
        (s, i) =>
          s.stageNumber !== i + 1 ||
          s.trafficPercentage !== expected[i] ||
          s.status !== "PENDING",
      )
    )
      throw new Error("Stage plan mismatch");

    if (
      old &&
      (!old.containerId || !old.containerName || old.imageTag === d.imageTag)
    )
      throw new Error("Missing stable runtime or same-version redeploy");

    if (!isAgentOnline(server)) throw new Error("Agent offline");

    if (old?.containerId)
      await verifyContainerHealth(server, d.targetId, old.containerId);

    await transitionDeployment(id, "PREPARING", "DEPLOYING");

    const app = await launchContainer(server, d.targetId, id, d.imageTag);

    await prisma.deployment.update({
      where: { id, status: "DEPLOYING" },
      data: { containerId: app.containerId, containerName: app.name },
    });

    await verifyContainerHealth(server, d.targetId, app.containerId);

    const scope = { deploymentId: id, targetId: d.targetId };
    await waitForMonitoring(scope);

    await transitionDeployment(id, "DEPLOYING", "ANALYZING");

    for (const stage of d.stages) {
      await prisma.deploymentStage.update({
        where: { id: stage.id, status: "PENDING" },
        data: { status: "RUNNING", startedAt: new Date() },
      });
      routed = true;

      await routeTraffic(
        server,
        old?.containerName ?? "dg-bootstrap",
        app.name,
        stage.trafficPercentage,
      );

      // Allow the proxy reload to settle before starting the stage's measurement window.
      await delay(2000);
      const evaluation = await evaluateStage(scope, Date.now(), policy);

      // Keep both passing and failing observations in the deployment timeline.
      await prisma.deploymentStage.update({
        where: { id: stage.id, status: "RUNNING" },
        data: { errorRate: evaluation.errorRate, latencyMs: evaluation.latencyMs },
      });

      if (evaluation.decision !== "PASS") {
        throw new Error(evaluation.reason);
      }

      await verifyContainerHealth(server, d.targetId, app.containerId);

      if (stage.trafficPercentage === 100) await confirmRoute(d.imageTag);

      await prisma.deploymentStage.update({
        where: { id: stage.id, status: "RUNNING" },
        data: { status: "PASSED", completedAt: new Date() },
      });
    }
    promotionStarted = true;

    await prisma.$transaction(async (tx) => {
      await tx.deployment.update({
        where: { id, status: "ANALYZING" },
        data: { status: "SUCCEEDED", completedAt: new Date() },
      });

      await tx.deploymentTarget.update({
        where: {
            id: d.targetId,
            AND: [
                {
                stableDeploymentId: d.previousDeploymentId,
                },
            ],
        },
        data: { stableDeploymentId: id },
      });

      await tx.auditLog.create({
        data: {
          projectId: d.target.projectId,
          deploymentId: id,
          action: "DEPLOYMENT_PROMOTED",
          description: d.imageTag,
        },
      });
    });
    return { deploymentId: id, status: "SUCCEEDED" };
  } catch (err) {
    const reason = (
      err instanceof Error ? err.message : "Deployment failed"
    ).slice(0, 500);

    if (promotionStarted)
      throw new Error(
        "Promotion outcome uncertain. Inspect DB and proxy before recovery: " +
          reason,
      );

    await prisma.deploymentStage
      .updateMany({
        where: { deploymentId: id, status: "RUNNING" },
        data: { status: "FAILED", completedAt: new Date() },
      })
      .catch(console.error);

    if (routed) await rollback(id, reason);
    else
      await prisma.deployment.updateMany({
        where: { id, status: { in: ["PREPARING", "DEPLOYING", "ANALYZING"] } },
        data: {
          status: "FAILED",
          failureReason: reason,
          completedAt: new Date(),
        },
      });
    throw err;
  }
}
