import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractFailureSignatures, filterVerifyOutput, runVerify } from '../lib/verify.mjs';

const bin = fileURLToPath(new URL('../bin/kstack.mjs', import.meta.url));

function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-verify-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function cli(t, ...args) {
  return spawnSync(process.execPath, [bin, 'verify', ...args], {
    cwd: workspace(t), encoding: 'utf8', timeout: 5000,
  });
}

for (const [signal, code] of [['SIGTERM', 143], ['SIGKILL', 137]]) {
  test('verify fails on ' + signal, { skip: process.platform === 'win32' }, (t) => {
    const args = ['--', process.execPath, '-e', `process.kill(process.pid, '${signal}')`];
    const res = cli(t, '--json', ...args);
    assert.equal(res.status, code);
    const report = JSON.parse(res.stdout);
    assert.equal(report.ok, false);
    assert.equal(report.failureKind, 'signal');
    assert.equal(report.signal, signal);
    assert.equal(report.exitCode, code);
    const human = cli(t, ...args);
    assert.equal(human.status, code);
    assert.match(human.stdout, /FAIL/);
    assert.ok(human.stdout.includes(signal));
  });
}

test('verify preserves normal exits', (t) => {
  const cwd = workspace(t);
  for (const code of [0, 7, 124]) {
    const report = runVerify([process.execPath, '-e', `process.exit(${code})`], { cwd });
    assert.equal(report.exitCode, code);
    assert.equal(report.ok, code === 0);
    assert.equal(report.failureKind, code ? 'exit' : null);
  }
});

test('verify enforces an opt-in timeout', (t) => {
  const res = cli(t, '--timeout-ms', '150', '--json', '--', process.execPath, '-e',
    'process.on("SIGTERM", () => {}); setTimeout(() => {}, 2000)');
  assert.equal(res.status, 124);
  const report = JSON.parse(res.stdout);
  assert.equal(report.failureKind, 'timeout');
  assert.equal(report.ok, false);
  assert.match(report.reason, /150/);
});

test('verify rejects invalid timeouts before execution', (t) => {
  for (const flag of ['--timeout-ms', '--timeout-ms=0', '--timeout-ms=-2', '--timeout-ms=1.5', '--timeout-ms=oops']) {
    assert.equal(cli(t, flag, '--', process.execPath, '-v').status, 2);
  }
});

test('verify distinguishes missing executables from command failures', (t) => {
  const cwd = workspace(t);
  const report = runVerify([join(cwd, 'missing-command')], { cwd });
  assert.equal(report.ok, false);
  assert.equal(report.failureKind, 'not-found');
  assert.equal(report.errorCode, 'ENOENT');
});

test('verify reports output overflow even if the child is killed', (t) => {
  const report = runVerify([process.execPath, '-e', 'process.stdout.write(Buffer.alloc(21 * 1024 * 1024, 65))'],
    { cwd: workspace(t) });
  assert.equal(report.ok, false);
  assert.equal(report.failureKind, 'overflow');
  assert.equal(report.errorCode, 'ENOBUFS');
});

test('command-specific filtering preserves the raw log and exit status', { skip: process.platform === 'win32' }, (t) => {
  const cwd = workspace(t);
  const path = join(cwd, 'tsc');
  const raw = 'demo.ts(1,1): error TS2322: mismatch\n/lib/lib.dom.d.ts\n';
  writeFileSync(path, '#!' + process.execPath + '\nprocess.stdout.write(' + JSON.stringify(raw) +
    ');process.exitCode=2;\n', { mode: 0o755 });
  const result = runVerify([path], { cwd });
  assert.equal(result.exitCode, 2);
  assert.deepEqual(result.output, [raw.split('\n')[0]]);
  assert.equal(readFileSync(result.logPath, 'utf8'), raw);
});

test('verify --no-log creates no .kstack dir and secrets are redacted in saved logs', (t) => {
  const cwd = workspace(t);
  const res = spawnSync(process.execPath, [bin, 'verify', '--no-log', '--json', '--', process.execPath, '-e', 'console.log("ok")'], {
    cwd, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).logPath, null);
  assert.equal(existsSync(join(cwd, '.kstack')), false);

  const fakeBearer = 'Bearer ' + 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.signature123';
  const fakeUrl = 'https://user:' + 'supersecretpass@example.com/api';
  const logRes = runVerify([process.execPath, '-e', `console.log(${JSON.stringify(fakeBearer + ' ' + fakeUrl)})`], { cwd });
  assert.equal(logRes.ok, true);
  const saved = readFileSync(logRes.logPath, 'utf8');
  assert.ok(!saved.includes('eyJhbGciOi'));
  assert.ok(!saved.includes('supersecretpass'));
  assert.ok(saved.includes('[REDACTED]'));
});

test('extractFailureSignatures groups duplicate failures and preserves distinct root causes', () => {
  const repeated = Array.from({ length: 18 }, (_, i) => [
    `✖ case ${i}`,
    "TypeError: Cannot read properties of undefined (reading 'token')",
    '  at lib/auth.mjs:44:10',
  ].join('\n'));
  repeated.push([
    '✖ edge case',
    'AssertionError: expected 401 got 500',
    '  at test/auth.test.mjs:91:5',
  ].join('\n'));
  const raw = repeated.join('\n');
  const sigs = extractFailureSignatures(raw, ['node', '--test']);
  assert.equal(sigs.length, 2);
  assert.equal(sigs[0].count, 18);
  assert.equal(sigs[1].count, 1);

  const filtered = filterVerifyOutput(raw, 1, 20, ['node', '--test']).join('\n');
  assert.match(filtered, /2 distinct signature\(s\) across 19 failing check\(s\)/);
  assert.match(filtered, /TypeError/);
  assert.match(filtered, /AssertionError/);
});

test('verify streams progress to stderr without polluting --json stdout', (t) => {
  const cwd = workspace(t);
  const res = spawnSync(
    process.execPath,
    [bin, 'verify', '--json', '--', process.execPath, '-e', 'console.log("passed 1")'],
    { cwd, encoding: 'utf8', env: { ...process.env, KSTACK_PROGRESS: '1' } }
  );
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(res.stderr, '');
});
