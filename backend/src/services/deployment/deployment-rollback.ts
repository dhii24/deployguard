import { prisma } from '../../config/prisma.js';
import { routeTraffic, delay } from './deployment-runtime.js';
import { transitionDeployment } from './deployment-state.js';

// This probe only works for the local, single-proxy demo.
export async function confirmRoute(tag: string) {

  const version = tag.split(':')[1];

  if (!version) throw new Error('Invalid version');

  let consecutive = 0;

  for (let i = 0; i < 12; i++) {
    await delay(500);

    try {
      const response = await fetch('http://127.0.0.1:8082/', {
        signal: AbortSignal.timeout(3000), headers: { Connection: 'close' },
      });

      const body = await response.json() as {version?: string};

      consecutive = response.ok && body.version === version ? consecutive + 1 : 0;

      if (consecutive === 3) return;
    } catch { consecutive = 0; }
  }
  throw new Error(`Could not confirm live route to ${tag}`);
}

export async function rollback(id: string, reason: string) {
  const d = await prisma.deployment.findUniqueOrThrow({where:{id},include:{target:true}});

  if (d.status !== 'ANALYZING' && d.status !== 'DEPLOYING') throw new Error('Unsafe rollback state');

  await transitionDeployment(id,d.status,'ROLLING_BACK',reason);

  if (!d.previousDeploymentId || !d.containerName || d.target.stableDeploymentId !== d.previousDeploymentId) {
    throw new Error('No confirmed previous route. Manual recovery required; target locked.');
  }

  const old = await prisma.deployment.findFirstOrThrow({where:{id:d.previousDeploymentId,targetId:d.targetId,status:'SUCCEEDED'}});

  if (!old.containerName) throw new Error('Missing stable container');

  await routeTraffic(d.target.serverId,old.containerName,d.containerName,0);

  await confirmRoute(old.imageTag);

  await prisma.$transaction(async tx => {
    await tx.deployment.update({where:{id,status:'ROLLING_BACK'},data:{status:'ROLLED_BACK',completedAt:new Date(),failureReason:reason}});
    await tx.auditLog.create({data:{deploymentId:id,projectId:d.target.projectId,action:'DEPLOYMENT_ROLLED_BACK',description:reason}});
  });
}