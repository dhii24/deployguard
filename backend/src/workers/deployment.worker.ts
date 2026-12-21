import { Worker } from 'bullmq';
import { redisOptions } from '../config/redis.options.js';
import type { DeploymentJobData } from '../queues/deployment.queue.js';
import { runDeployment } from '../services/deployment/deployment-engine.js';

export function startDeploymentWorker() {
  const worker = new Worker<DeploymentJobData>('deployments', async job => {
    if (job.name !== 'deploy' || job.id !== job.data.deploymentId) throw new Error('Invalid job');
    return runDeployment(job.data);
  }, {connection:{...redisOptions,maxRetriesPerRequest:null},concurrency:1});
  worker.on('error',err=>console.error('Worker error',err));
  worker.on('failed',(job,err)=>console.error('Job failed',job?.id,err.message));
  worker.on('completed',job=>console.log('Deployment succeeded',job.id));
  return worker;
}