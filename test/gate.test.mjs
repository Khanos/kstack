import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { getKstackRoot } from '../lib/cli-utils.mjs';
import { deriveGatePlan, runGate } from '../lib/gate.mjs';

function makeRepo(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-gate-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[k];
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
  const cli = (...args) => spawnSync(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'), ...args], {
    cwd, env, encoding: 'utf8',
  });
  const write = (rel, content) => {
    const abs = join(cwd, rel);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  };
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  write('src/a.js', 'export const a = 1;\n');
  write('test/a.test.js', 'test("a", () => { assert.equal(1, 1); });\n');
  write('README.md', '# Demo\n\nSee `src/a.js`.\n');
  git('add', '.');
  git('commit', '-m', 'init');
  return { cwd, git, cli, write };
}

test('deriveGatePlan scales checks by tier, changed files, and available tools', () => {
  const srcChanges = new Map([['src/a.js', {}]]);
  const t0 = deriveGatePlan({ tier: 0, changes: srcChanges, availableTools: {} });
  assert.equal(t0.deslop, true);
  assert.equal(t0.tamper, false);
  assert.equal(t0.docCheck, false);
  assert.equal(t0.blastRadius, false);

  const testChanges = new Map([['test/a.test.js', {}]]);
  assert.equal(deriveGatePlan({ tier: 0, changes: testChanges }).tamper, true);

  const t1 = deriveGatePlan({ tier: 1, changes: srcChanges, deletedFiles: [] });
  assert.equal(t1.blastRadius, true);
  assert.equal(t1.tamper, true);
  assert.equal(t1.docCheck, false);

  const t2NoOx = deriveGatePlan({ tier: 2, changes: srcChanges, availableTools: { oxlint: false } });
  assert.equal(t2NoOx.docCheck, true);
  assert.equal(t2NoOx.secrets, true);
  assert.equal(t2NoOx.crap, false);
  assert.equal(t2NoOx.crapReason, 'oxlint unavailable');

  const t2WithOx = deriveGatePlan({ tier: 2, changes: srcChanges, availableTools: { oxlint: true } });
  assert.equal(t2WithOx.crap, true);
});

test('gate catches combined slop, tamper, and doc failures in one pass and skips missing oxlint', (t) => {
  const { cwd, cli, write } = makeRepo(t);
  write('src/a.js', 'export const a = 1;\nconsole.log("debug");\n');
  write('test/a.test.js', 'test.' + 'skip("a", () => { assert.equal(1, 1); });\n');
  write('README.md', '# Demo\n\nSee `src/missing.js`.\n');

  const res = cli('gate', '--tier', '2', '--read-only', '--json');
  assert.equal(res.status, 1);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, false);
  const rules = new Set(report.findings.map((f) => f.rule));
  assert.ok(rules.has('debug-log'));
  assert.ok(rules.has('tamper/test-skipped'));
  assert.ok(rules.has('doc/path'));
  const crap = report.checks.find((c) => c.name === 'crap');
  assert.equal(crap.status, 'skipped');
  assert.equal(crap.reason, 'oxlint unavailable');
});

test('gate --read-only never writes .kstack and non-git dir fails closed', (t) => {
  const { cwd, cli } = makeRepo(t);
  const res = cli('gate', '--tier', '2', '--read-only', '--json');
  assert.equal(res.status, 0);
  assert.equal(JSON.parse(res.stdout).ok, true);
  assert.equal(runGate({ cwd, tier: 2, readOnly: true }).ok, true);
  const nonGit = mkdtempSync(join(tmpdir(), 'kstack-nongit-'));
  t.after(() => rmSync(nonGit, { recursive: true, force: true }));
  const bad = runGate({ cwd: nonGit, tier: 1 });
  assert.equal(bad.ok, false);
  assert.equal(bad.exitCode, 2);
});

test('gate catches untracked code slop and reports large-diff-file as non-blocking note', (t) => {
  const { cli, write } = makeRepo(t);
  write('src/new-dirty.js', 'debugger;\nexport const x = 1;\n');
  const dirtyRes = cli('gate', '--tier', '1', '--read-only', '--json');
  assert.equal(dirtyRes.status, 1);
  assert.ok(JSON.parse(dirtyRes.stdout).findings.some((f) => f.rule === 'debug-log' && f.file === 'src/new-dirty.js'));

  const big = Array.from({ length: 260 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n';
  write('src/new-dirty.js', big);
  const bigRes = cli('gate', '--tier', '1', '--read-only', '--json');
  assert.equal(bigRes.status, 0, bigRes.stdout);
  const parsed = JSON.parse(bigRes.stdout);
  assert.equal(parsed.ok, true);
  assert.ok(parsed.notes.some((n) => n.rule === 'large-diff-file'));
});
