import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { analyzeBlastRadius } from '../lib/blast-radius.mjs';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-radius-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ['api', 'other', 'test']) mkdirSync(join(cwd, dir));
  return cwd;
}

test('resolves short imports, indexes, TS output paths and ignores unrelated names', (t) => {
  const cwd = fixture(t);
  const target = 'api/id.ts';
  writeFileSync(join(cwd, target), 'export const id = 1;');
  writeFileSync(join(cwd, 'api/index.js'), 'export { id } from "./id.js";');
  writeFileSync(join(cwd, 'test/id.test.js'), 'require("../api/id"); import("../api/id"); import "../api";');
  writeFileSync(join(cwd, 'other/id.ts'), '');
  writeFileSync(join(cwd, 'other/app.ts'), 'import "./id"; // import "../api/id"\nconst label = "../api/id";');
  const res = analyzeBlastRadius(['./api/id.ts', 'api/index.js'], cwd);
  assert.deepEqual(res.byTarget[target], ['api/index.js', 'test/id.test.js']);
  assert.deepEqual(res.byTarget['api/index.js'], ['test/id.test.js']);
  assert.equal(res.totalDependents, 2);
  assert.deepEqual(res.impactedTests, ['test/id.test.js']);
  assert.equal(res.scan.complete, true);
});

test('candidate imports and truncated scans cannot silently imply low risk', (t) => {
  const cwd = fixture(t);
  writeFileSync(join(cwd, 'a.js'), 'import "@/api/client";');
  writeFileSync(join(cwd, 'test_client.py'), 'from api.client import fetch');
  const res = analyzeBlastRadius(['api/client.ts'], cwd, 2);
  assert.equal(res.scan.complete, true);
  assert.equal(res.totalDependents, 0);
  assert.deepEqual(res.candidates['api/client.ts'], ['a.js', 'test_client.py']);
  assert.equal(res.risk, 'unknown');
  const partial = analyzeBlastRadius(['api/id.ts'], cwd, 1);
  assert.equal(partial.scan.truncated, true);
  assert.equal(partial.scan.scanned, 1);
  assert.equal(partial.risk, 'unknown');
  assert.equal(analyzeBlastRadius(['x.js'], join(cwd, 'absent')).scan.complete, false);
});
