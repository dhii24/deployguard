import 'dotenv/config';
import { createServer } from 'node:http';
import app from './app.js';
import { prisma } from './config/prisma.js';
import { redis } from './config/redis.js';
import { sessionRedis } from './config/session.js';
import { initializeAgentGateway } from './agent/agent.gateway.js';
import { isAgentOnline } from './agent/agent.manager.js';
import { deploymentQueue } from './queues/deployment.queue.js';
import { startDeploymentWorker } from './workers/deployment.worker.js';

async function main() {
  await prisma.$connect();
  await sessionRedis.connect();
  const server = createServer(app);
  const gateway = await initializeAgentGateway(server);
  const port = Number(process.env.PORT ?? 5001);
  let worker: ReturnType<typeof startDeploymentWorker> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopping = false;
  if (process.env.DEPLOYMENT_WORKER_ENABLED === 'true') {
    const id = process.env.DEPLOYMENT_TARGET_ID;
    if (!id) throw new Error('Missing DEPLOYMENT_TARGET_ID');
    const target = await prisma.deploymentTarget.findUniqueOrThrow({where:{id}});
    console.log('Waiting for agent',target.serverId);
    timer = setInterval(()=>{
      if (!stopping && !worker && isAgentOnline(target.serverId)) {
        clearInterval(timer);
        worker = startDeploymentWorker();
        console.log('Deployment worker started');
      }
    },1000);
  }

  server.listen(port,()=>console.log('API listening on',port));
  
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    console.log('Draining worker; keep agent running');
    const closed = new Promise<void>(resolve=>server.close(()=>resolve()));
    await worker?.close();
    await gateway.close();
    await closed;
    await deploymentQueue.close();
    await Promise.all([prisma.$disconnect(),redis.quit(),sessionRedis.quit()]);
    process.exit(0);
  }
  for (const signal of ['SIGINT','SIGTERM'] as const) process.on(signal,()=>{void shutdown().catch(fatal);});
}
function fatal(error: unknown) { console.error(error); process.exit(1); }
main().catch(fatal);