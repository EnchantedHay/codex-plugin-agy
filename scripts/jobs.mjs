import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { readJob } from './runtime.mjs';

export function resultText(dir, job) {
  if (job.status !== 'completed') return [job.id, job.status, job.error].filter(Boolean).join('  ');
  const text = fs.readFileSync(path.join(dir, job.id, 'result.txt'), 'utf8');
  const jobReference = job.kind === 'rescue' ? '\n\nJob ID: ' + job.id : '';
  return text.trimEnd() + jobReference + (job.thread ? '\n\ncodex resume ' + job.thread : '');
}

export async function start(dir, job, args, prompt, background, { onReady } = {}) {
  const directory = path.join(dir, job.id);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const child = fork(fileURLToPath(new URL('./worker.mjs', import.meta.url)), [], {
    detached: background, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  });
  const exited = once(child, 'exit');
  const ready = once(child, 'message');
  child.send({ directory, job, args, prompt });
  const [ack] = await Promise.race([ready, exited]);
  if (!ack?.ready) throw Error('Could not start Codex worker. ' + resultText(dir, readJob(dir, job.id)));
  onReady?.();
  if (background) {
    if (child.connected) child.disconnect();
    child.unref();
    return 'Started ' + job.id + '\n/codex-status ' + job.id;
  }
  await exited;
  const final = readJob(dir, job.id);
  if (final.status !== 'completed') throw Error(resultText(dir, final));
  return resultText(dir, final);
}
