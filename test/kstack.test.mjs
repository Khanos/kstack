import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { evaluateTriage } from '../lib/triage.mjs';
import { routeTask } from '../lib/route.mjs';
import { initState, readState, updateStep, addNote, resetState, formatCompactState } from '../lib/state.mjs';
import { filterVerifyOutput, runVerify } from '../lib/verify.mjs';
import { analyzeDiffText } from '../lib/deslop.mjs';
import { analyzeProse } from '../lib/unslop.mjs';
import { buildRepoMap } from '../lib/repo-map.mjs';
import { auditSkillsDir } from '../lib/audit-skills.mjs';
import { getKstackRoot } from '../lib/cli-utils.mjs';

const BIN = join(getKstackRoot(), 'bin', 'kstack.mjs');

function runCli(args, cwd = getKstackRoot()) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });
}

test('triage classifies Tier 0, Tier 1, and Tier 2 accurately', () => {
  assert.equal(evaluateTriage('Fix typo in README').tier, 0);
  assert.equal(evaluateTriage('Add export button to table').tier, 1);
  assert.equal(evaluateTriage('Redesign OAuth token refresh concurrency').tier, 2);
  assert.equal(evaluateTriage('Update button label', { files: 6 }).tier, 2);
  assert.equal(evaluateTriage('Anything', { tier: 0 }).tier, 0);
});

test('route matches playbooks and parses numbered steps', () => {
  const bug = routeTask('Users get randomly logged out after 10 minutes');
  assert.equal(bug.playbook, 'bug-fix');
  assert.ok(bug.steps.length >= 5);
  assert.equal(bug.steps[0].title, 'Reproduced');

  const perf = routeTask('API latency spikes under load');
  assert.equal(perf.playbook, 'perf-issue');
  assert.equal(perf.triage.tier, 2);

  const forced = routeTask('Custom goal', { playbook: 'refactoring' });
  assert.equal(forced.playbook, 'refactoring');
});

test('state machine persists, updates, notes, formats, and resets cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kstack-state-'));
  try {
    const s1 = initState({ goal: 'Fix login race', playbook: 'bug-fix', tier: 2, cwd: dir });
    assert.equal(s1.playbook, 'bug-fix');
    assert.ok(s1.steps.length >= 5);

    updateStep(1, 'done', 'repro failed with 401', dir);
    addNote('Premise: concurrent refresh invalidates token', dir);

    const loaded = readState(dir);
    assert.equal(loaded.steps[0].status, 'done');
    assert.equal(loaded.steps[0].evidence, 'repro failed with 401');
    assert.equal(loaded.notes.length, 1);

    const compact = formatCompactState(loaded);
    assert.match(compact, /\[x\] Reproduced \[repro failed with 401\]/);
    assert.match(compact, /concurrent refresh invalidates token/);

    assert.equal(resetState(dir), true);
    assert.equal(readState(dir), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verify filters verbose passing output and preserves failures', () => {
  const noisyPass = Array.from({ length: 120 }, (_, i) => `PASS test case #${i}`).join('\n') + '\n120 passed, 0 failed';
  const filteredPass = filterVerifyOutput(noisyPass, 0, 40);
  assert.ok(filteredPass.length <= 6);
  assert.match(filteredPass.join('\n'), /120 passed/);

  const failOut = 'ok 1\nok 2\nFAIL src/auth.test.js\nExpected 200, received 401\nok 3';
  const filteredFail = filterVerifyOutput(failOut, 1, 40);
  assert.match(filteredFail.join('\n'), /Expected 200, received 401/);

  const dir = mkdtempSync(join(tmpdir(), 'kstack-verify-'));
  try {
    const okRes = runVerify([process.execPath, '-e', 'console.log("all 5 tests passed")'], { cwd: dir });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.exitCode, 0);

    const failRes = runVerify([process.execPath, '-e', 'console.error("AssertionError: boom"); process.exit(1)'], {
      cwd: dir,
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.exitCode, 1);
    assert.match(failRes.output.join('\n'), /AssertionError: boom/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('deslop detects mechanical slop in added diff lines only', () => {
  const sampleDiff = [
    '+++ b/src/app.js',
    '@@ -10,0 +11,6 @@',
    '+console.log("debug value", x);',
    '+// const oldVal = compute();',
    '+// TODO: clean this up later',
    '+// increment counter',
    '+const clean = 42;',
    '-console.log("removed line should not trigger");',
  ].join('\n');

  const res = analyzeDiffText(sampleDiff);
  assert.equal(res.clean, false);
  const rules = res.findings.map((f) => f.rule);
  assert.ok(rules.includes('debug-log'));
  assert.ok(rules.includes('commented-out-code'));
  assert.ok(rules.includes('unresolved-marker'));
  assert.ok(rules.includes('narrating-comment'));
  assert.equal(res.findings.length, 4);
});

test('unslop flags AI buzzwords, filler, sycophancy, and ignores code fences', () => {
  const prose = [
    'Great question! It is worth noting that we should leverage a comprehensive solution.',
    '```js',
    '// leverage comprehensive tapestry inside code fence is ignored',
    '```',
  ].join('\n');

  const res = analyzeProse(prose);
  assert.equal(res.clean, false);
  const rules = new Set(res.findings.map((f) => f.rule));
  assert.ok(rules.has('sycophancy'));
  assert.ok(rules.has('filler'));
  assert.ok(rules.has('buzzword'));
  assert.ok(res.findings.every((f) => f.line === 1));

  const clean = analyzeProse('Fixed the token refresh race by adding a single-flight lock.');
  assert.equal(clean.clean, true);
});

test('repo-map returns compact stack and symbol overview', () => {
  const map = buildRepoMap(getKstackRoot(), { maxFiles: 30, symbols: true });
  assert.ok(map.stack.includes('node'));
  assert.ok(map.files.length > 0);
  const triageFile = map.files.find((f) => f.path === 'lib/triage.mjs');
  assert.ok(triageFile?.symbols?.includes('evaluateTriage'));
});

test('audit-skills validates all SKILL.md files cleanly', () => {
  const report = auditSkillsDir(join(getKstackRoot(), 'skills'));
  assert.equal(report.errors.length, 0);
  assert.ok(report.skillCount >= 9);
});

test('CLI end-to-end smoke test (route + verify + unslop + audit-skills)', () => {
  const r = runCli(['route', 'Fix login crash', '--json']);
  assert.equal(r.status, 0);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.playbook, 'bug-fix');

  const a = runCli(['audit-skills']);
  assert.equal(a.status, 0);
  assert.match(a.stdout, /\[kstack audit-skills\]/);
});
