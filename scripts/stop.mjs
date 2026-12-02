import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { dataDirectory, readJob, reviewTarget, workspace } from './runtime.mjs';
import { start } from './jobs.mjs';

async function review(input) {
  const cwd = input.cwd || input.workspacePaths?.[0];
  const normalStop = ['NO_TOOL_CALL', 'model_stop'].includes(input.terminationReason);
  // CLI 1.5 can report continuationActive=false on the second NO_TOOL_CALL.
  // Its execution counter starts at zero; the older model_stop format starts at one.
  const firstExecution = input.terminationReason === 'NO_TOOL_CALL' ? 0 : 1;
  const continuation = input.continuationActive || input.executionNum > firstExecution;
  if (!cwd || !input.fullyIdle || !normalStop || continuation) return;
  const root = workspace(cwd), dir = dataDirectory(root);
  const config = path.join(dir, 'config.json');
  if (!fs.existsSync(config) || !JSON.parse(fs.readFileSync(config, 'utf8')).reviewGate) return;
  if ((await reviewTarget(root, 'working-tree')).empty) return;
  const job = { id: randomUUID(), kind: 'gate', status: 'running', root, started: new Date().toISOString() };
  const prompt = 'Review the staged, unstaged and untracked changes for concrete blocking defects. ' +
    'Return ALLOW on the first line if there are none. Otherwise begin with BLOCK: and give the file, line and correction.';
  await start(dir, job, ['exec', '--json', '--ephemeral', '--sandbox', 'read-only', '-'], prompt, true);
  const deadline = Date.now() + 300000;
  while (Date.now() < deadline) {
    const state = readJob(dir, job.id);
    if (state.status === 'completed') {
      const verdict = fs.readFileSync(path.join(dir, job.id, 'result.txt'), 'utf8').trim();
      if (/^BLOCK:/i.test(verdict)) return { decision: 'continue', reason: verdict };
      if (!/^ALLOW\b/i.test(verdict)) throw Error('Codex returned an unrecognized verdict.');
      return;
    }
    if (!['running', 'unknown'].includes(state.status)) throw Error(state.error || state.status);
    await delay(250);
  }
  fs.writeFileSync(path.join(dir, job.id, 'cancel'), 'Codex review timed out after 5 minutes.');
  throw Error('Codex review timed out.');
}

try {
  const decision = await review(JSON.parse(fs.readFileSync(0, 'utf8')));
  console.log(JSON.stringify(decision || { decision: 'stop' }));
} catch (error) {
  console.error('Codex review gate: ' + error.message);
  console.log(JSON.stringify({ decision: 'stop', reason: error.message }));
}
