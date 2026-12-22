import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkSpecCoverage } from '../lib/spec-check.mjs';
import { getKstackRoot } from '../lib/cli-utils.mjs';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-proof-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const spec = join(cwd, 'spec.md');
  const results = join(cwd, 'results.tap');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = (...args) => spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8' });
  const cli = () => run(join(getKstackRoot(), 'bin/kstack.mjs'), 'spec-check', spec,
    '--results', results, '--tests', cwd, '--json');
  return { cwd, spec, results, run, cli };
}

test('real Node TAP distinguishes exact IDs, skips, comments and checked boxes', (t) => {
  const { cwd, spec, results, run, cli } = fixture(t);
  writeFileSync(spec, '- [x] [REQ-1] returns 200\n- [ ] [REQ-10] rejects duplicates\n- [ ] [REQ-2] loads\n');
  writeFileSync(join(cwd, 'api.test.mjs'), [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    "test('[REQ-10] rejects duplicates', () => assert.equal(new Set([1, 1]).size, 1));",
    "test.skip('[REQ-2] loads', () => {});",
  ].join('\n'));
  const actual = run('--test', '--test-reporter=tap', 'api.test.mjs');
  assert.equal(actual.status, 0, actual.stderr);
  writeFileSync(results, actual.stdout);
  const output = cli();
  assert.equal(output.status, 1, output.stdout);
  const report = JSON.parse(output.stdout);
  assert.equal(report.rows[0].referencedInTests, false);
  assert.equal(report.declared, 1);
  assert.equal(report.referenced, 2);
  assert.equal(report.covered, 1);
  assert.deepEqual(report.gaps.map((row) => row.id), ['REQ-1', 'REQ-2']);
  writeFileSync(spec, '- [ ] [REQ-10] rejects duplicates\n');
  assert.equal(cli().status, 0);
});

test('failed or TODO tests invalidate passing evidence for the same TSV ID', (t) => {
  const { cwd, results } = fixture(t);
  const spec = join(cwd, 'spec.tsv');
  writeFileSync(spec, 'id\trequirement\tstatus\nA-1\tExample\tdone\n');
  for (const result of ['not ok 2 - [A-1] fails', 'ok 2 - [A-1] pending # TODO']) {
    writeFileSync(results, 'TAP version 13\nok 1 - [A-1] passes\n' + result + '\n1..2\n');
    assert.equal(checkSpecCoverage(spec, null, results).covered, 0);
  }
});

test('invalid inputs never pass coverage', (t) => {
  const { spec, results, cli } = fixture(t);
  writeFileSync(spec, '- [REQ-1] Works\n');
  assert.equal(cli().status, 2);
  for (const report of ['', 'TAP version 13\nok 1 - [REQ-1] works\n', 'TAP version 13\n1..0\n']) {
    writeFileSync(results, report);
    assert.equal(cli().status, 2);
  }
  writeFileSync(results, 'TAP version 13\nok 1 - [REQ-1] works\n1..1\n');
  for (const contents of ['# Heading', '- [REQ-1] First\n- [REQ-1] Second\n']) {
    writeFileSync(spec, contents);
    assert.equal(cli().status, 2);
  }
});
