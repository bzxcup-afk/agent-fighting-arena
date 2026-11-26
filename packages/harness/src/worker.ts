import { parentPort, workerData } from 'node:worker_threads';
import { runJob, type MatchJob } from './batch';
import type { FighterPack } from './pack';

const cache = new Map<string, FighterPack>();
const outDir = (workerData as { outDir: string | null }).outDir ?? undefined;
parentPort!.on('message', async (job: MatchJob) => {
  parentPort!.postMessage(await runJob(job, { outDir, cache }));
});
