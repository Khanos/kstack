import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { getKstackRoot } from '../lib/cli-utils.mjs';

test('offline evaluation harness rejects 5/5 broken solutions and confirms zero read-only writes', () => {
  const script = join(getKstackRoot(), 'scripts', 'eval-e2e-harness.mjs');
  const res = spawnSync(process.execPath, [script, '--json'], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.brokenRejected, '5/5');
  assert.equal(report.readOnlyClean, true);
});
