import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getKstackRoot } from '../lib/cli-utils.mjs';
import { runTriggerEval } from '../lib/eval.mjs';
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
