import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { heartbeatIntervalMs, readJob, reviewTarget } from '../scripts/runtime.mjs';

const cli = fileURLToPath(new URL('../scripts/companion.mjs', import.meta.url));
const hook = fileURLToPath(new URL('../scripts/stop.mjs', import.meta.url));
const thread = '138f1038-ff8e-4e83-b835-857f5935183c';

test('plugin commands share jobs within a workspace and pass literal prompts to Codex', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy codex test '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'sample repo'), bin = path.join(root, 'bin');
  fs.mkdirSync(repo);
  const windows = process.platform === 'win32';
  const fake = windows ? path.join(bin, 'node_modules/@openai/codex/bin/codex.js') : path.join(bin, 'codex');
  fs.mkdirSync(path.dirname(fake), { recursive: true });
  fs.writeFileSync(fake, `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('codex-cli test'); return; }
if (args[0] === 'login') { console.log('Logged in'); return; }
const prompt = fs.readFileSync(0, 'utf8');
const threadId = args.includes('resume') ? args[args.indexOf('resume') + 1] :
  (prompt === 'second task' ? '22bd3b22-6250-48ec-9deb-a2ba0d72211a' : '${thread}');
console.log(JSON.stringify({ type: 'thread.started', thread_id: threadId }));
if (prompt === 'slow') setInterval(() => {}, 1000);
else fs.writeFileSync(args[args.indexOf('--output-last-message') + 1],
  args.includes('--ephemeral') ? 'BLOCK: example.js line 1' : JSON.stringify({ args, prompt }));
`, { mode: 0o700 });
  const env = { ...process.env, CODEX_AGY_DATA: path.join(root, 'data') };
  const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH');
  env[pathKey] = bin + path.delimiter + env[pathKey];
  const run = (command, args, input) => spawnSync(command, args, {
    cwd: repo, env, input, encoding: 'utf8', windowsHide: true, timeout: 20000
  });
  function ok(command, args, input) {
    const result = run(command, args, input);
    assert.equal(result.status, 0, result.error?.message || result.stderr);
    return result.stdout.trim();
  }
  const call = (...args) => ok(process.execPath, [cli, ...args]);
  const stop = extra => JSON.parse(ok(process.execPath, [hook], JSON.stringify({
    workspacePaths: [repo], terminationReason: 'model_stop', fullyIdle: true, ...extra
  }))).decision;
  ok('git', ['init', '-q', '-b', 'main']);
  ok('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'base']);
  assert.match(call('review'), /No changes/);
  fs.writeFileSync(path.join(repo, 'example.js'), 'let x = 1;');
  const launch = call('review', '--background');
  const id = launch.match(/Started ([\da-f-]+)/)[1];
  assert.equal(JSON.parse(call('status', id, '--wait')).status, 'completed');
  assert.match(call('result', id), /--uncommitted/);
  ok('git', ['add', 'example.js']);
  ok('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'change']);
  assert.match(call('review', '--base', 'HEAD~1'), /--base/);
  fs.appendFileSync(path.join(repo, 'example.js'), '\n');
  assert.match(call('adversarial-review', '--', 'check concurrency'), /check concurrency/);
  const prompt = '测试 $HOME & "a b" | dir\npath C:\\project\\src';
  const file = path.join(root, 'handoff notes.txt');
  fs.writeFileSync(file, prompt);
  const firstResult = call('rescue', '--prompt-file', file);
  const firstId = firstResult.match(/Job ID: ([\da-f-]+)/)[1];
  const rescue = JSON.parse(firstResult.split('\n\n')[0]);
  assert.equal(rescue.prompt, prompt);
  assert.ok(rescue.args.includes('read-only'));
  const resume = JSON.parse(call('rescue', '--resume', '--write', 'continue').split('\n\n')[0]);
  assert.ok(resume.args.includes(thread) && resume.args.includes('workspace-write'));
  call('rescue', 'second task');
  const explicit = JSON.parse(call('rescue', '--resume-job', firstId, '--write', 'fix').split('\n\n')[0]);
  assert.equal(explicit.args[explicit.args.indexOf('resume') + 1], thread);
  assert.ok(explicit.args.includes('workspace-write'));
  assert.equal(run(process.execPath, [cli, 'rescue', '--resume-job', id]).status, 1);
  assert.match(call('transfer', '--prompt-file', file), /codex resume /);
  assert.match(call('status', '--cwd', root), /No Codex jobs/);
  const slow = call('rescue', '--background', 'slow').match(/Started ([\da-f-]+)/)[1];
  const data = path.join(env.CODEX_AGY_DATA, fs.readdirSync(env.CODEX_AGY_DATA)[0]);
  const brokenId = randomUUID();
  fs.mkdirSync(path.join(data, brokenId));
  fs.writeFileSync(path.join(data, brokenId, 'job.json'), '{');
  assert.match(call('status'), new RegExp(brokenId + '.*unreadable'));
  assert.match(call('result', firstId), new RegExp(firstId));
  const before = JSON.parse(call('status', slow));
  assert.ok(Date.parse(before.lastActivityAt));
  await delay(heartbeatIntervalMs + 500);
  const after = JSON.parse(call('status', slow));
  assert.equal(after.status, 'running');
  assert.ok(after.heartbeatAt > before.heartbeatAt);
  assert.ok(after.elapsedMs > before.elapsedMs);
  assert.equal(after.lastActivityAt, before.lastActivityAt);
  assert.equal(JSON.parse(call('cancel', slow)).status, 'cancelled');
  const managed = spawn(process.execPath, [cli, 'rescue', '--host-task', 'slow'], {
    cwd: repo, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
  });
  const exited = once(managed, 'exit');
  const stdout = readline.createInterface({ input: managed.stdout });
  const [started] = await once(stdout, 'line', { signal: AbortSignal.timeout(15000) });
  const managedId = started.match(/^Started ([\da-f-]+)$/)[1];
  assert.equal(managed.exitCode, null);
  assert.equal(JSON.parse(call('status', managedId)).status, 'running');
  assert.equal(JSON.parse(call('cancel', managedId)).status, 'cancelled');
  assert.equal((await exited)[0], 1);
  assert.equal(stop({}), 'stop');
  call('setup', '--enable-review-gate');
  assert.equal(stop({}), 'continue');
  assert.equal(stop({ terminationReason: 'NO_TOOL_CALL', executionNum: 0 }), 'continue');
  assert.equal(stop({ terminationReason: 'NO_TOOL_CALL', executionNum: 1, continuationActive: false }), 'stop');
  assert.equal(stop({ terminationReason: 'USER_CANCELED' }), 'stop');
  assert.equal(stop({ continuationActive: true }), 'stop');
  call('setup', '--disable-review-gate');
  assert.equal(stop({}), 'stop');

  const noCodex = spawnSync(process.execPath, [cli, 'rescue', '--background', 'offline'], {
    cwd: repo, env: { ...env, [pathKey]: root }, encoding: 'utf8', windowsHide: true, timeout: 10000
  });
  assert.equal(noCodex.status, 1);
  assert.doesNotMatch(noCodex.stdout, /Started/);
  assert.match(noCodex.stderr, /ENOENT/);
  const failedId = noCodex.stderr.match(/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/)[0];
  assert.equal(readJob(data, failedId).status, 'failed');

  const legacyId = randomUUID();
  const legacy = { id: legacyId, started: new Date().toISOString(), kind: 'rescue', status: 'running', pid: process.pid };
  fs.mkdirSync(path.join(data, legacyId));
  const metadata = path.join(data, legacyId, 'job.json');
  fs.writeFileSync(metadata, JSON.stringify(legacy));
  assert.equal(readJob(data, legacyId).status, 'unknown');
  fs.writeFileSync(metadata, JSON.stringify({ ...legacy, heartbeatAt: '2000-01-01T00:00:00Z' }));
  assert.equal(readJob(data, legacyId).status, 'unknown');
});

test('large working trees support automatic, working-tree and explicit base review', async t => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'agy large tree '));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (args, input) => {
    const result = spawnSync('git', args, { cwd: repo, input, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git(['init', '-q', '-b', 'main']);
  git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'base']);
  const blob = git(['hash-object', '-w', '--stdin'], 'sample');
  const entries = Array.from({ length: 8500 }, (_, i) => '100644 ' + blob + '\t' + 'a'.repeat(132) + i + '\n');
  git(['update-index', '--index-info'], entries.join(''));
  assert.equal((await reviewTarget(repo, 'working-tree')).empty, false);
  assert.deepEqual((await reviewTarget(repo)).args, ['--uncommitted']);
  assert.equal((await reviewTarget(repo, 'auto', 'main')).empty, true);
});
