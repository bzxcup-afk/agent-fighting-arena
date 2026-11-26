// 测试专用 worker：第 1 场直接退出进程，第 2 场抛出未捕获异常，其余正常跑
import { parentPort, workerData } from 'node:worker_threads';
import { runJob, type MatchJob } from '../src/batch';

parentPort!.on('message', async (job: MatchJob) => {
  if (job.index === 1) process.exit(3);
  if (job.index === 2) setTimeout(() => { throw new Error('worker 崩了'); });
  else parentPort!.postMessage(await runJob(job, { outDir: (workerData as { outDir: string | null }).outDir ?? undefined }));
});
