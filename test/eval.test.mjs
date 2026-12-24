import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getKstackRoot } from '../lib/cli-utils.mjs';
import { loadSuite, runSuites, runTriggerEval, suiteNames } from '../lib/eval.mjs';
import { PLAYBOOK_RULES } from '../lib/route.mjs';

const sample = { prompt: 'Fix typo in README', expectedPlaybook: 'bug-fix' };

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-eval-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cli = (...args) => spawnSync(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'), 'eval', ...args],
    { cwd, encoding: 'utf8' });
  const save = (data) => writeFileSync(join(cwd, 'cases.json'), data);
  return { cli, save };
}

test('eval defaults to built-in cases only without a file', (t) => {
  const { cli } = fixture(t);
  const res = cli('--json');
  assert.equal(res.status, 0);
  const report = JSON.parse(res.stdout);
  assert.equal(report.source, 'builtin');
  assert.equal(report.file, null);
  assert.equal(report.coverage.covered, PLAYBOOK_RULES.length);
  assert.deepEqual(report.coverage.uncovered, []);
  assert.match(cli().stdout, /builtin/);
});

test('missing files and extra arguments cannot select another suite', (t) => {
  const { cli } = fixture(t);
  for (const args of [['missing.json'], [''], ['a.json', 'b.json'], ['.']]) {
    const res = cli(...args, '--json');
    assert.equal(res.status, 2);
    const report = JSON.parse(res.stdout);
    assert.equal(report.source, 'custom');
    assert.ok(report.error);
    assert.equal(report.passed, undefined);
  }
  assert.match(cli('missing.json').stderr, /missing.json/);
});

test('malformed, empty and non-array suites exit 2 with JSON errors', (t) => {
  const { cli, save } = fixture(t);
  for (const data of ['', '{', '[]', '{}', 'null']) {
    save(data);
    const res = cli('cases.json', '--json');
    assert.equal(res.status, 2);
    assert.ok(JSON.parse(res.stdout).error);
  }
});

test('schema errors identify the case and invalid field', () => {
  for (const [invalid, field] of [[null, 'object'], [[], 'object'], [{}, 'prompt'],
    [{ ...sample, prompt: '  ' }, 'prompt'], [{ ...sample, prompt: 1 }, 'prompt'],
    [{ prompt: 'test' }, 'expectedPlaybook'], [{ ...sample, expectedPlaybook: 'unknown' }, 'expectedPlaybook'],
    [{ ...sample, expectedTeir: 0 }, 'expectedTeir']]) {
    assert.throws(() => runTriggerEval([sample, invalid]), new RegExp('Case 2.*' + field));
  }
  for (const expectedTier of [null, '0', 1.5, -1, 3, true]) {
    assert.throws(() => runTriggerEval([{ ...sample, expectedTier }]), /Case 1.*expectedTier/);
  }
});

test('partial custom suite without tier checks passes and reports no tier score', (t) => {
  const { cli, save } = fixture(t);
  save(JSON.stringify([sample, sample]));
  const res = cli('--json', 'cases.json');
  assert.equal(res.status, 0);
  const report = JSON.parse(res.stdout);
  assert.equal(report.source, 'custom');
  assert.equal(report.file, 'cases.json');
  assert.equal(report.total, 2);
  assert.equal(report.coverage.covered, 1);
  assert.equal(report.coverage.uncovered.length, PLAYBOOK_RULES.length - 1);
  assert.deepEqual(report.tierAccuracy, { passed: 0, total: 0, passRate: null });
  const text = cli('cases.json').stdout;
  assert.match(text, /custom.*cases.json/);
  assert.match(text, /Tier accuracy: N\/A/);
});

test('routing and tier mismatches are scored independently and exit 1', (t) => {
  const { cli, save } = fixture(t);
  save(JSON.stringify([sample, { ...sample, expectedTier: 2 },
    { ...sample, expectedPlaybook: 'feature', expectedTier: 0 }]));
  const res = cli('cases.json', '--json');
  assert.equal(res.status, 1);
  const report = JSON.parse(res.stdout);
  assert.deepEqual(report.playbookAccuracy, { passed: 2, total: 3, passRate: 66.7 });
  assert.deepEqual(report.tierAccuracy, { passed: 1, total: 2, passRate: 50 });
  assert.equal(report.passRate, 33.3);
  assert.equal(report.coverage.covered, 2);
  assert.equal(report.failed, 2);
  assert.deepEqual(report.failures.map((entry) => entry.caseNumber), [2, 3]);
});

test('named fixtures validate with three baseline or variation prompts per playbook', () => {
  const groups = Object.fromEntries(suiteNames.map((name) => [name, loadSuite(name)]));
  const all = Object.values(groups).flat();
  assert.equal(all.length, 150);
  assert.equal(new Set(all.map((c) => c.prompt)).size, all.length);
  const ordinary = [...groups.baseline, ...groups.variations];
  for (const { name } of PLAYBOOK_RULES) {
    assert.equal(ordinary.filter((c) => c.expectedPlaybook === name).length, 3, name);
  }
});

test('aggregate scores weight cases and keep suite-local failure numbers', () => {
  const report = runSuites({
    first: [sample, { ...sample, expectedTier: 0 }],
    second: [{ ...sample, expectedPlaybook: 'feature', expectedTier: 1 }],
  });
  assert.equal(report.passRate, 66.7);
  assert.equal(report.playbookAccuracy.passRate, 66.7);
  assert.equal(report.tierAccuracy.passRate, 50);
  assert.equal(report.coverage.covered, 2);
  assert.equal(report.categories.first.passed, 2);
  assert.equal(report.categories.second.failed, 1);
  assert.equal(report.failures.length, 1);
  assert.equal(report.failures[0].suite, 'second');
  assert.equal(report.failures[0].caseNumber, 1);
  assert.throws(() => runSuites({}), /No evaluation suites/);
});

test('named suite loads from outside the repository and invalid selectors exit 2', (t) => {
  const { cli } = fixture(t);
  const res = cli('--suite', 'baseline', '--json');
  assert.equal(res.status, 0, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.source, 'suite');
  assert.equal(report.suite, 'baseline');
  assert.equal(report.categories.baseline.total, 26);
  assert.match(cli('--suite=baseline').stdout, /baseline: playbook/);
  for (const args of [['--suite', 'all', 'cases.json'], ['--suite=../baseline'], ['--suite', 'typo']]) {
    const invalid = cli(...args, '--json');
    assert.equal(invalid.status, 2);
    assert.ok(JSON.parse(invalid.stdout).error);
  }
});

test('frozen suites preserve baseline, routing quality and high-risk recall', () => {
  const report = runSuites(Object.fromEntries(suiteNames.map((name) => [name, loadSuite(name)])));
  assert.equal(report.categories.baseline.failed, 0);
  assert.ok(report.playbookAccuracy.passRate >= 95);
  assert.ok(report.tierAccuracy.passRate >= 95);
  assert.ok(report.passRate >= 95);
  assert.deepEqual(report.failures.filter((f) => f.expectedTier === 2 && f.actualTier !== 2), []);
});

test('read-only questions and prohibited actions do not authorize delivery', () => {
  const report = runTriggerEval([
    { prompt: 'Explain how to merge this branch.', expectedPlaybook: 'investigation' },
    { prompt: 'Never ship this branch, review the diff.', expectedPlaybook: 'code-review' },
    { prompt: 'Do not open a PR.', expectedPlaybook: 'alignment' },
    { prompt: 'Add permission checks for cross-tenant access', expectedPlaybook: 'feature', expectedTier: 2 },
    { prompt: 'Autopilot this queue, no merge', expectedPlaybook: 'autopilot-stack', expectedTier: 2 },
    { prompt: 'Explain how to build and merge a queue of PRs', expectedPlaybook: 'investigation', expectedTier: 1 },
    { prompt: 'Plan only: refactor the cache overnight', expectedPlaybook: 'multi-phase-plan', expectedTier: 2 },
    { prompt: 'Read-only audit of a bug', expectedPlaybook: 'investigation', expectedTier: 1 },
    { prompt: 'Fix the crash and open a PR', expectedPlaybook: 'bug-fix', expectedTier: 1 },
  ]);
  assert.deepEqual(report.failures, []);
});
