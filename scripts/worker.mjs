import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { codexCommand, heartbeatIntervalMs, writeJson } from './runtime.mjs';

function terminate(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode) return;
  if (process.platform === 'win32') {
    const result = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    if (result.status !== 0) throw Error('Could not stop the Codex process tree.');
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
}

async function run({ job, directory, args, prompt }) {
  const metadata = path.join(directory, 'job.json');
  const output = path.join(directory, 'result.txt');
  const cancel = path.join(directory, 'cancel');
  job.pid = process.pid;
  let interval, child, lastMessage = '', diagnostic = '', cancelled = false;
  function saveProgress() {
    // A transient filesystem error can wait for the next heartbeat.
    // Initial and final state writes are mandatory.
    try { writeJson(metadata, job); }
    catch (error) { diagnostic = (diagnostic + '\n' + error.message).slice(-8000); }
  }
  try {
    const [command, ...prefix] = codexCommand();
    // The output flag applies to exec, resume and review. Insert before the subcommand.
    args.splice(1, 0, '--output-last-message', output);
    child = spawn(command, [...prefix, ...args], {
      cwd: job.root, detached: process.platform !== 'win32', windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    await once(child, 'spawn');
    const completion = once(child, 'close');
    child.stdin.on('error', () => {}); // An early CLI failure is reported by close/stderr.
    child.stdin.end(prompt);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-8000); });
    job.heartbeatAt = new Date().toISOString();
    job.lastActivityAt = null;
    writeJson(metadata, job);
    if (process.send) process.send({ ready: true });
    readline.createInterface({ input: child.stdout }).on('line', line => {
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (!event?.type) return;
      job.lastActivityAt = new Date().toISOString();
      if (event.type === 'thread.started' && event.thread_id && !args.includes('--ephemeral')) {
        job.thread = event.thread_id;
        saveProgress();
      }
      if (event.type === 'item.completed' && event.item?.type === 'agent_message') lastMessage = event.item.text;
      if (event.type === 'error' || event.type === 'turn.failed') diagnostic += '\n' + (event.message || event.error?.message || 'Codex turn failed.');
    });
    interval = setInterval(() => {
      if (Date.now() - Date.parse(job.heartbeatAt) >= heartbeatIntervalMs) {
        job.heartbeatAt = new Date().toISOString();
        saveProgress();
      }
      if (!cancelled && fs.existsSync(cancel)) {
        try { terminate(child); cancelled = true; }
        catch (error) { diagnostic = error.message; }
      }
    }, 200);
    const [code, signal] = await completion;
    if (cancelled) {
      job.status = 'cancelled';
      const reason = fs.readFileSync(cancel, 'utf8').trim();
      if (reason) job.error = reason;
    }
    else {
      if (code !== 0) throw Error(diagnostic.trim() || 'Codex exited with ' + (signal || code));
      if (job.kind === 'transfer' && !job.thread) throw Error('Codex did not return a resumable thread ID.');
      if (!fs.existsSync(output) || !fs.statSync(output).size) {
        if (!lastMessage) throw Error(diagnostic.trim() || 'Codex returned no final answer.');
        fs.writeFileSync(output, lastMessage, { mode: 0o600 });
      }
      job.status = 'completed';
    }
  } catch (error) {
    job.status = 'failed';
    job.error = error.message;
  } finally {
    clearInterval(interval);
    job.finished = new Date().toISOString();
    writeJson(metadata, job);
    if (process.connected) process.disconnect();
  }
}

process.once('message', request => {
  run(request).catch(error => { console.error(error.message); process.exitCode = 1; });
});
