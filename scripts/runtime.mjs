import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

export const heartbeatIntervalMs = 5000;
const jobIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export function codexCommand() {
  if (process.platform === 'win32') {
    for (const directory of (process.env.PATH || '').split(path.delimiter).filter(path.isAbsolute)) {
      const executable = path.join(directory, 'codex.exe');
      if (fs.existsSync(executable)) return [executable];
      const npmEntry = path.join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (fs.existsSync(npmEntry)) return [process.execPath, npmEntry];
    }
  }
  return ['codex'];
}

function git(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
}

export function workspace(cwd) {
  const root = git(cwd, ['rev-parse', '--show-toplevel']);
  return fs.realpathSync(root.status === 0 ? root.stdout.trim() : cwd);
}

export function dataDirectory(root) {
  const key = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex');
  return path.join(process.env.CODEX_AGY_DATA || path.join(os.homedir(), '.gemini', 'codex-plugin-agy'), key);
}

export function writeJson(file, value) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function hasWorkingTreeChanges(cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['status', '--porcelain', '-z', '--untracked-files=normal'], {
      cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    });
    let changed = false, diagnostic = '';
    child.stdout.on('data', () => { changed = true; });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-4000); });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) resolve(changed);
      else reject(Error(diagnostic.trim() || 'git status failed.'));
    });
  });
}

export async function reviewTarget(cwd, scope = 'auto', base) {
  if (!['auto', 'branch', 'working-tree'].includes(scope)) throw Error('Use --scope auto, working-tree or branch.');
  if (base && scope === 'working-tree') throw Error('Choose --base or --scope working-tree.');
  if (!base && scope !== 'branch') {
    const changed = await hasWorkingTreeChanges(cwd);
    if (changed || scope === 'working-tree') {
      return { args: ['--uncommitted'], description: 'staged, unstaged and untracked working tree changes', empty: !changed };
    }
  }
  let candidates = [base];
  if (!base) {
    const remote = git(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
    if (remote.error) throw remote.error;
    candidates = [remote.stdout.trim(), 'main', 'master', 'trunk'].filter(Boolean);
  }
  for (const ref of candidates) {
    const result = git(cwd, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']);
    if (result.error) throw result.error;
    if (result.status !== 0) continue;
    const commit = result.stdout.trim();
    const diff = git(cwd, ['diff', '--quiet', commit + '...HEAD', '--']);
    if (![0, 1].includes(diff.status)) throw Error(diff.stderr.trim());
    return { args: ['--base', commit], description: 'changes from the merge base of ' + commit + ' to HEAD', empty: diff.status === 0 };
  }
  throw Error('Cannot resolve the base commit. Pass --base <ref> or --scope working-tree.');
}

export function readJob(dir, id) {
  if (!jobIdPattern.test(id)) throw Error('Invalid job ID.');
  const file = path.join(dir, id, 'job.json');
  if (!fs.existsSync(file)) throw Error('Job not found in this workspace: ' + id);
  let job;
  try {
    job = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (job?.id !== id || typeof job.started !== 'string' || !Number.isFinite(Date.parse(job.started)) ||
        typeof job.kind !== 'string' || (job.thread != null && typeof job.thread !== 'string') ||
        !['running', 'completed', 'failed', 'cancelled'].includes(job.status)) throw Error('Invalid job metadata.');
  } catch (error) {
    throw Error('Cannot read job ' + id + ': ' + error.message);
  }
  job.elapsedMs = Math.max(0, (job.finished ? Date.parse(job.finished) : Date.now()) - Date.parse(job.started));
  if (job.status === 'running') {
    if (!Number.isSafeInteger(job.pid) || job.pid <= 0) return { ...job, status: 'unknown', error: 'Missing worker PID.' };
    try { process.kill(job.pid, 0); }
    catch (error) {
      if (error.code === 'ESRCH') return { ...job, status: 'failed', error: 'The worker exited before saving a result.' };
    }
    const heartbeat = Date.parse(job.heartbeatAt);
    if (!Number.isFinite(heartbeat) || Date.now() - heartbeat > 6 * heartbeatIntervalMs) {
      return { ...job, status: 'unknown', error: 'Worker heartbeat is unavailable or stale.' };
    }
  }
  return job;
}

export function listJobs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, 'job.json')))
    .map(entry => {
      try { return readJob(dir, entry.name); }
      catch (error) { return { id: entry.name, started: '', kind: '?', status: 'unreadable', error: error.message }; }
    })
    .sort((a, b) => b.started.localeCompare(a.started));
}
