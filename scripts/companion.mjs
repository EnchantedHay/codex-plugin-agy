import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { start, resultText } from './jobs.mjs';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { codexCommand, dataDirectory, listJobs, readJob, reviewTarget, workspace, writeJson } from './runtime.mjs';

const string = { type: 'string' }, flag = { type: 'boolean' };
const execution = { wait: flag, background: flag, 'host-task': flag, model: string };
const options = {
  setup: { 'enable-review-gate': flag, 'disable-review-gate': flag },
  review: { ...execution, base: string, scope: string },
  'adversarial-review': { ...execution, base: string, scope: string, 'prompt-file': string },
  rescue: { ...execution, resume: flag, 'resume-job': string, fresh: flag, write: flag, effort: string, 'prompt-file': string },
  transfer: { 'prompt-file': string },
  status: { wait: flag, 'timeout-ms': string }, result: {}, cancel: {}
};
const usage = 'node companion.mjs <' + Object.keys(options).join('|') + '> [--cwd <workspace>] [options]';

function setup(dir, values) {
  if (values['enable-review-gate'] && values['disable-review-gate']) throw Error('Choose one review gate setting.');
  const config = path.join(dir, 'config.json');
  if (values['enable-review-gate'] || values['disable-review-gate']) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeJson(config, { reviewGate: Boolean(values['enable-review-gate']) });
  }
  const enabled = fs.existsSync(config) && JSON.parse(fs.readFileSync(config, 'utf8')).reviewGate;
  const [command, ...prefix] = codexCommand();
  const check = args => spawnSync(command, [...prefix, ...args], { encoding: 'utf8', windowsHide: true });
  const version = check(['--version']);
  if (version.status !== 0) throw Error('Codex CLI unavailable. Install with npm install -g @openai/codex.');
  const auth = check(['login', 'status']);
  const lines = [version.stdout.trim(), (auth.stdout || auth.stderr || '').trim(), 'Review gate: ' + (enabled ? 'on' : 'off')];
  if (auth.status !== 0) { lines.push('Run codex login in a terminal.'); process.exitCode = 1; }
  return lines.join('\n');
}

async function manage(action, dir, positionals, values) {
  if (positionals.length > 1) throw Error('Expected one job ID.');
  const id = positionals[0];
  if (action === 'status' && !id && !values.wait) {
    return listJobs(dir).map(job => {
      const fields = [job.started, job.id, job.kind, job.status];
      if (['running', 'unknown'].includes(job.status)) {
        fields.push(Math.floor(job.elapsedMs / 1000) + 's', 'last activity: ' + (job.lastActivityAt || 'unknown'));
      }
      return fields.join('  ');
    }).join('\n') || 'No Codex jobs in this workspace.';
  }
  let job = id ? readJob(dir, id) : listJobs(dir).find(item =>
    item.status !== 'unreadable' && (action !== 'cancel' || item.status === 'running'));
  if (!job) throw Error('No matching Codex job in this workspace.');
  if (action === 'result') return resultText(dir, job);
  if (action === 'cancel') {
    if (!['running', 'unknown'].includes(job.status)) return job.id + '  ' + job.status;
    fs.writeFileSync(path.join(dir, job.id, 'cancel'), '');
  }
  if (values.wait || action === 'cancel') {
    const timeout = Number(values['timeout-ms'] ?? (action === 'cancel' ? 5000 : 240000));
    if (!Number.isFinite(timeout) || timeout < 0) throw Error('Invalid --timeout-ms.');
    const end = Date.now() + timeout;
    while ((job.status === 'running' || (action === 'cancel' && job.status === 'unknown')) && Date.now() < end) {
      await delay(200);
      job = readJob(dir, job.id);
    }
  }
  return JSON.stringify(job, null, 2);
}

async function main() {
  const [action, ...argv] = process.argv.slice(2);
  if (!action || action === '--help') return usage;
  if (!Object.hasOwn(options, action)) throw Error(usage);
  const { values, positionals } = parseArgs({ args: argv, options: { cwd: string, ...options[action] }, allowPositionals: true });
  const cwd = path.resolve(values.cwd || '.');
  const root = workspace(cwd), dir = dataDirectory(root);
  if (action === 'setup') return setup(dir, values);
  if (['status', 'result', 'cancel'].includes(action)) return manage(action, dir, positionals, values);
  if ([values.wait, values.background, values['host-task']].filter(Boolean).length > 1) throw Error('Choose one execution mode.');
  if ([values.resume, values['resume-job'] !== undefined, values.fresh].filter(Boolean).length > 1) {
    throw Error('Choose one of --resume, --resume-job <ID> or --fresh.');
  }
  if (values['prompt-file'] && positionals.length) throw Error('Pass a prompt file or prompt text.');
  let prompt = values['prompt-file'] ? fs.readFileSync(path.resolve(cwd, values['prompt-file']), 'utf8') : positionals.join(' ');
  const job = { id: randomUUID(), kind: action, root, started: new Date().toISOString(), status: 'running' };
  const args = ['exec', '--json', '--sandbox', values.write ? 'workspace-write' : 'read-only'];
  if (values.model) args.push('--model', values.model === 'spark' ? 'gpt-5.3-codex-spark' : values.model);
  if (values.effort) {
    if (!['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(values.effort)) throw Error('Invalid reasoning effort.');
    args.push('-c', 'model_reasoning_effort="' + values.effort + '"');
  }
  if (action === 'review' || action === 'adversarial-review') {
    if (action === 'review' && prompt) throw Error('Use adversarial-review to supply a focus.');
    const target = await reviewTarget(root, values.scope, values.base);
    if (target.empty) return 'No changes to review in ' + target.description + '.';
    if (action === 'review') args.push('review', ...target.args);
    else {
      prompt = 'Challenge the design assumptions and failure modes of the ' + target.description +
        '. Inspect the actual Git changes and relevant callers. Report material findings with file, line, impact and a concrete fix. If none, say so.\nUser focus: ' + prompt;
      args.push('-');
    }
  } else {
    args.push('--skip-git-repo-check');
    if (values.resume || values['resume-job'] !== undefined) {
      const resumable = item => item.kind === 'rescue' && item.status === 'completed' && item.thread;
      const previous = values.resume ? listJobs(dir).find(resumable) : readJob(dir, values['resume-job']);
      if (!previous || !resumable(previous)) throw Error('A completed rescue job with a thread ID is required.');
      args.push('resume', previous.thread);
      if (!prompt.trim()) prompt = 'Continue the previous task.';
    }
    if (!prompt.trim()) throw Error('Provide the task or handoff summary as text or via --prompt-file.');
    if (action === 'transfer') prompt = 'Keep this Antigravity handoff as context for the next user turn. Acknowledge it briefly and wait for instructions.\n\n' + prompt;
    args.push('-');
  }
  return start(dir, job, args, prompt, Boolean(values.background), {
    onReady: values['host-task'] ? () => console.log('Started ' + job.id + '\n/codex-status ' + job.id) : undefined
  });
}

main().then(text => console.log(text)).catch(error => { console.error(error.message); process.exitCode = 1; });
