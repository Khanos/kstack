import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getKstackRoot } from '../lib/cli-utils.mjs';
import { parseHandoffInput, validateHandoff } from '../lib/handoff.mjs';

function makeRepo(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-handoff-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[k];
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
  const cli = (args, opts = {}) => spawnSync(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'), ...args], {
    cwd, env, encoding: 'utf8', ...opts,
  });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  writeFileSync(join(cwd, 'a.js'), 'line1\nline2\nline3\n');
  writeFileSync(join(cwd, 'b.js'), 'line1\n');
  git('add', '.');
  git('commit', '-m', 'init');
  return { cwd, cli };
}

test('handoff validates YAML/JSON contract, false-green traps, line bounds, read-only and slice limits', (t) => {
  const { cwd, cli } = makeRepo(t);

  const validYaml = [
    'status: done',
    'mode: write',
    'files: [a.js]',
    'verification:',
    '  cmd: "npm test"',
    '  exit: 0',
    '  counts: "10 passed, 0 failed"',
    '  git_head: "abc1234"',
    '  log_ref: none',
    'findings: ["a.js:2 — updated value"]',
    'risks: ["none"]',
  ].join('\n');
  const parsed = parseHandoffInput(validYaml);
  assert.equal(validateHandoff(parsed, { cwd, allowedFiles: ['a.js'] }).ok, true);

  // False-green || true trap rejected
  assert.equal(validateHandoff({
    ...parsed,
    verification: { cmd: 'npm test || true', exit: 0, counts: '0' },
  }, { cwd }).ok, false);

  // Missing verification exit code rejected
  assert.equal(validateHandoff({
    ...parsed,
    verification: { cmd: 'npm test', exit: 1 },
  }, { cwd }).ok, false);

  // Out-of-bounds line citation rejected
  const badLine = validateHandoff({ ...parsed, findings: ['a.js:999 — ghost'] }, { cwd });
  assert.equal(badLine.ok, false);
  assert.ok(badLine.errors.some((e) => e.includes('out of range')));

  // Out-of-slice edit rejected
  writeFileSync(join(cwd, 'b.js'), 'modified\n');
  const sliceFail = validateHandoff(parsed, { cwd, allowedFiles: ['a.js'] });
  assert.equal(sliceFail.ok, false);
  assert.ok(sliceFail.errors.some((e) => e.includes('outside allowed slice')));

  // Read-only violation detected via CLI --stdin
  const roRes = cli(['handoff', 'check', '--stdin', '--mode', 'read-only', '--json'], {
    input: JSON.stringify({
      status: 'done',
      mode: 'read-only',
      files: ['a.js'],
      verification: { cmd: 'none', exit: 0 },
      findings: [],
      risks: ['none'],
    }),
  });
  assert.equal(roRes.status, 1);
  assert.ok(JSON.parse(roRes.stdout).errors.some((e) => e.includes('Read-only handoff violated')));

  // --baseline-dirty allows pre-existing dirty files in read-only mode
  const roBaseline = cli(['handoff', 'check', '--stdin', '--mode', 'read-only', '--baseline-dirty', 'b.js', '--json'], {
    input: JSON.stringify({
      status: 'done',
      mode: 'read-only',
      files: ['a.js'],
      verification: { cmd: 'none', exit: 0 },
      findings: ['See api.example.com:8080 and a.js:1 and a.js:999'],
      risks: ['none'],
    }),
  });
  assert.equal(roBaseline.status, 1);
  const baseErrors = JSON.parse(roBaseline.stdout).errors;
  assert.ok(!baseErrors.some((e) => e.includes('Read-only handoff violated')));
  assert.ok(!baseErrors.some((e) => e.includes('api.example.com')));
  assert.ok(baseErrors.some((e) => e.includes('a.js:999')));

  // || : false-green trap rejected
  assert.equal(validateHandoff({
    ...parsed,
    verification: { cmd: 'npm test || :', exit: 0, counts: '0' },
  }, { cwd }).ok, false);

  // Passing both --stdin and a positional file exits 2
  const both = cli(['handoff', 'check', 'a.js', '--stdin'], { input: '{}' });
  assert.equal(both.status, 2);
});
