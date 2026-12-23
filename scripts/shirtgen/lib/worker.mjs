// Worker thread: renders the jobs the main thread hands it, one at a time.
import { parentPort } from 'node:worker_threads';
import { runJob } from './job.mjs';

parentPort.on('message', async (job) => {
  try {
    const r = await runJob(job);
    parentPort.postMessage({ ok: true, id: job.id, ...r });
  } catch (e) {
    parentPort.postMessage({ ok: false, id: job.id, error: String((e && e.stack) || e) });
  }
});
