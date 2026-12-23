import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { evaluateTriage } from '../lib/triage.mjs';
import { PLAYBOOK_RULES, routeTask } from '../lib/route.mjs';
import { initState, readState, updateStep, addNote, pauseState, resetState, formatCompactState } from '../lib/state.mjs';
import { filterVerifyOutput, runVerify } from '../lib/verify.mjs';
import { analyzeDiffText, applySafeFixes, findUnusedImportsInLine } from '../lib/deslop.mjs';
import { analyzeProse } from '../lib/unslop.mjs';
import { buildRepoMap } from '../lib/repo-map.mjs';
import { auditSkillsDir } from '../lib/audit-skills.mjs';
import { parseWorktreePorcelain } from '../lib/worktree.mjs';
import { analyzeBlastRadius } from '../lib/blast-radius.mjs';
import { summarizePrPayload } from '../lib/pr-status.mjs';
import { computeStats, runBench } from '../lib/bench.mjs';
import { checkSpecCoverage } from '../lib/spec-check.mjs';
import { addQueueItem, formatQueue, readQueue, updateQueueItem } from '../lib/queue.mjs';
import { runTriggerEval } from '../lib/eval.mjs';
import { inspectSetupStatus, installToHarness } from '../lib/setup.mjs';
import { runSkillCi } from '../lib/skill-ci.mjs';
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

test('route covers all 25 playbooks and parses numbered steps', () => {
  assert.equal(PLAYBOOK_RULES.length, 25);
  for (const rule of PLAYBOOK_RULES) {
    const routed = routeTask('test', { playbook: rule.name });
    assert.equal(routed.playbook, rule.name);
    assert.ok(routed.steps.length >= 3, `Expected >=3 steps in ${rule.name}`);
  }
});

test('state machine persists, updates, pauses, formats, and resets cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kstack-state-'));
  try {
    const s1 = initState({ goal: 'Fix login race', playbook: 'bug-fix', tier: 2, cwd: dir });
    assert.equal(s1.playbook, 'bug-fix');
    updateStep(1, 'done', 'repro failed with 401', dir);
    addNote('Premise: concurrent refresh invalidates token', dir);
    pauseState({ reason: 'EOD handoff', next: 'Implement lock', cwd: dir });

    const loaded = readState(dir);
    assert.equal(loaded.steps[0].status, 'done');
    assert.equal(loaded.paused.reason, 'EOD handoff');

    // Active/paused state refuses silent overwrite and clears stale evidence on transition
    assert.throws(() => initState({ goal: 'Overwrite attempt', playbook: 'feature', cwd: dir }), /Active unfinished state/);
    updateStep(1, 'skipped', '', dir);
    assert.equal(readState(dir).steps[0].evidence, '');

    const compact = formatCompactState(loaded);
    assert.match(compact, /\[x\] Reproduced \[repro failed with 401\]/);
    assert.match(compact, /paused: EOD handoff/);

    assert.equal(resetState(dir), true);
    assert.equal(readState(dir), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('route guards --init on read-only, clarification, and active state, and keeps multiline steps', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kstack-route-guard-'));
  try {
    // Multiline continuation preserved (autopilot-stack step 1)
    const stackRoute = routeTask('Autopilot this queue, no merge');
    assert.equal(stackRoute.playbook, 'autopilot-stack');
    assert.match(stackRoute.steps[0].detail, /kstack queue ready --json/);

    // Read-only --files 1 never downgrades to Tier 0
    const review = routeTask('Review this PR', { files: 1 });
    assert.equal(review.playbook, 'code-review');
    assert.equal(review.triage.tier, 1);

    // Read-only and clarification skip --init truthfully
    const roRes = runCli(['route', '--init', '--json', 'Read-only audit of a bug'], dir);
    assert.equal(roRes.status, 0);
    const roJson = JSON.parse(roRes.stdout);
    assert.equal(roJson.stateInitialized, false);
    assert.equal(roJson.stateSkipReason, 'read-only-or-session-playbook');
    assert.equal(readState(dir), null);

    const clRes = runCli(['route', '--init', '--json', 'Do not open a PR.'], dir);
    assert.equal(clRes.status, 0);
    const clJson = JSON.parse(clRes.stdout);
    assert.equal(clJson.stateInitialized, false);
    assert.equal(clJson.stateSkipReason, 'clarification-required');
    assert.equal(readState(dir), null);

    // First write task initializes; second refuses overwrite while unfinished
    const okRes = runCli(['route', '--init', '--json', 'Add rate limiter'], dir);
    assert.equal(okRes.status, 0);
    assert.equal(JSON.parse(okRes.stdout).stateInitialized, true);
    assert.equal(readState(dir).playbook, 'feature');

    const dupRes = runCli(['route', '--init', '--json', 'Fix login crash'], dir);
    assert.equal(dupRes.status, 0);
    const dupJson = JSON.parse(dupRes.stdout);
    assert.equal(dupJson.stateInitialized, false);
    assert.equal(dupJson.stateSkipReason, 'active-state-exists');
    assert.equal(readState(dir).playbook, 'feature');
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

    const failRes = runVerify([process.execPath, '-e', 'console.error("AssertionError: boom"); process.exit(1)'], {
      cwd: dir,
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.exitCode, 1);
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

test('deslop catches cheat codes, unused imports, high comment ratio, and safe auto-fixes', () => {
  const tsDiff = [
    '+++ b/src/service.ts',
    '@@ -1,0 +1,4 @@',
    '+const x = data as any;',
    '+// eslint-disable-next-line no-console',
    '+try { run(); } catch (e) {}',
    '+const ok = 1;',
  ].join('\n');

  const tsRes = analyzeDiffText(tsDiff);
  const tsRules = tsRes.findings.map((f) => f.rule);
  assert.ok(tsRules.includes('type-evasion'));
  assert.ok(tsRules.includes('lint-suppression'));
  assert.ok(tsRules.includes('empty-catch'));

  const unused = findUnusedImportsInLine(
    "import { usedFn, unusedFn as aliasUnused } from './mod.js';",
    "import { usedFn, unusedFn as aliasUnused } from './mod.js';\nusedFn();\n"
  );
  assert.deepEqual(unused, ['aliasUnused']);

  const commentHeavyDiff = [
    '+++ b/src/noisy.js',
    '@@ -1,0 +1,20 @@',
    ...Array.from({ length: 8 }, (_, i) => `+// explanation line ${i}`),
    ...Array.from({ length: 12 }, (_, i) => `+const v${i} = ${i};`),
  ].join('\n');
  const ratioRes = analyzeDiffText(commentHeavyDiff);
  assert.ok(ratioRes.findings.some((f) => f.rule === 'high-comment-ratio'));

  const dir = mkdtempSync(join(tmpdir(), 'kstack-deslop-fix-'));
  try {
    const file = join(dir, 'dirty.js');
    writeFileSync(file, 'const a = 1;   \n  debugger;\nconst b = 2;\n');
    const plans = [];
    analyzeDiffText('+++ b/dirty.js\n@@ -0,0 +1,2 @@\n+const a = 1;   \n+  debugger;\n', { plans });
    const { fixed } = applySafeFixes(plans, dir);
    assert.equal(fixed.length, 1);
    assert.equal(fixed[0].changes, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
  assert.ok(res.findings.every((f) => f.line === 1));
  assert.equal(analyzeProse('Fixed the token refresh race by adding a single-flight lock.').clean, true);
});

test('repo-map returns compact stack and symbol overview', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kstack-map-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'package.json'), '{}');
  writeFileSync(join(root, 'triage.mjs'), 'export function evaluateTriage() {}');
  const map = buildRepoMap(root, { maxFiles: 2, symbols: true });
  assert.ok(map.stack.includes('node'));
  const triageFile = map.files.find((f) => f.path === 'triage.mjs');
  assert.ok(triageFile?.symbols?.includes('evaluateTriage'));
});

test('worktree porcelain parser extracts branch, head, detached, and prunable flags', () => {
  const sample = [
    'worktree /repo/main',
    'HEAD 1234567890abcdef',
    'branch refs/heads/main',
    '',
    'worktree /repo/.worktrees/feat-a',
    'HEAD abcdef1234567890',
    'detached',
    'prunable gitdir file points to non-existent location',
  ].join('\n');
  const parsed = parseWorktreePorcelain(sample);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].branch, 'main');
  assert.equal(parsed[1].detached, true);
  assert.equal(parsed[1].prunable, true);
});

test('blast-radius finds direct callers and impacted tests', () => {
  const res = analyzeBlastRadius(['lib/triage.mjs'], getKstackRoot());
  assert.ok(res.totalDependents >= 2);
  assert.ok(res.byTarget['lib/triage.mjs'].includes('lib/route.mjs'));
  assert.ok(res.impactedTests.includes('test/kstack.test.mjs'));
});

test('pr-status summarizes checks and merge readiness', () => {
  const ready = summarizePrPayload({
    number: 12,
    title: 'Fix race',
    url: 'https://github.com/x/y/pull/12',
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: 'APPROVED',
    statusCheckRollup: [{ name: 'ci', conclusion: 'SUCCESS' }],
  });
  assert.equal(ready.readyToMerge, true);

  const failing = summarizePrPayload({
    number: 13,
    title: 'Broken',
    url: 'https://github.com/x/y/pull/13',
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    statusCheckRollup: [{ name: 'unit-tests', conclusion: 'FAILURE' }],
  });
  assert.equal(failing.readyToMerge, false);
  assert.deepEqual(failing.failingChecks, ['unit-tests']);
});

test('bench computes stats and executes repeatable runs', () => {
  const stats = computeStats([10, 20, 30, 40, 50]);
  assert.equal(stats.median, 30);
  assert.equal(stats.min, 10);
  assert.equal(stats.max, 50);

  const res = runBench([process.execPath, '-e', 'process.exit(0)'], { runs: 2, warmup: 0 });
  assert.equal(res.ok, true);
  assert.equal(res.samples.length, 2);
});

test('spec-check detects covered requirements and gaps', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kstack-spec-'));
  try {
    const specFile = join(dir, 'spec.md');
    const testsDir = join(dir, 'tests');
    mkdirSync(testsDir);
    writeFileSync(specFile, '- [ ] [REQ-1] Must return 200\n- [ ] [REQ-2] Must reject invalid token\n');
    writeFileSync(join(testsDir, 'api.test.js'), '// covers REQ-1\n');

    const cov = checkSpecCoverage(specFile, testsDir);
    assert.equal(cov.total, 2);
    assert.equal(cov.referenced, 1);
    assert.equal(cov.covered, 0);
    assert.equal(cov.gaps.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('queue engine adds, updates, and formats autopilot items', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kstack-queue-'));
  try {
    addQueueItem({ title: 'PR 1: auth lock', playbook: 'bug-fix', mode: 'stack' }, dir);
    updateQueueItem('Q1', { status: 'verified', prUrl: 'https://example.com/pr/1' }, dir);
    const q = readQueue(dir);
    assert.equal(q.items.length, 1);
    assert.equal(q.items[0].status, 'verified');
    assert.match(formatQueue(q), /Q1 \[verified/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('eval engine passes 100% of default trigger cases across all 25 playbooks', () => {
  const report = runTriggerEval();
  assert.equal(report.failed, 0, JSON.stringify(report.failures, null, 2));
  assert.equal(report.passRate, 100);
});

test('setup engine installs symlinks cleanly into isolated temp home', () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'kstack-home-'));
  try {
    const dry = installToHarness('claude', { apply: false, home: fakeHome });
    assert.ok(dry.actions.length >= 40);
    assert.ok(dry.actions.every((a) => a.action === 'would-link'));

    const applied = installToHarness('claude', { apply: true, home: fakeHome });
    assert.ok(applied.actions.every((a) => a.action === 'linked'));

    const st = inspectSetupStatus(fakeHome);
    assert.equal(st.harnesses.claude.linkedSkills, st.totalSkills);
  } finally {
    rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('skill-ci and audit-skills pass with zero errors', () => {
  const audit = auditSkillsDir(join(getKstackRoot(), 'skills'));
  assert.equal(audit.errors.length, 0);
  assert.ok(audit.skillCount >= 40);

  const ci = runSkillCi();
  assert.equal(ci.ok, true, JSON.stringify(ci.errors, null, 2));
});

test('CLI end-to-end smoke test across new commands', () => {
  assert.equal(runCli(['route', 'Babysit PR #7 until CI is green', '--json']).status, 0);
  assert.equal(runCli(['eval']).status, 0);
  assert.equal(runCli(['skill-ci']).status, 0);
});
