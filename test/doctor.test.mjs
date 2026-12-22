import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { tools } from './tool-fixture.mjs';

test('doctor probes versions only and validates pins even without inputs', (t) => {
  const { cwd, fake, cli } = tools(t);
  const before = readdirSync(cwd);
  assert.equal(cli('doctor', '--require-tool=eslint@1.0.0').status, 2);
  for (const invalid of ['eslint', 'ruff@latest', 'evil@1.0.0']) {
    assert.equal(cli('doctor', '--require-tool', invalid).status, 2);
  }
  fake('eslint', 'require("node:fs").writeFileSync("unexpected", "")', 'v9.1.1');
  const report = cli('doctor', '--require-tool=eslint@9.1.1', '--json');
  assert.equal(report.status, 0);
  const entry = JSON.parse(report.stdout).checks.find((c) => c.tool === 'eslint');
  assert.ok(entry.selected);
  assert.equal(entry.version, '9.1.1');
  assert.equal(cli('deslop', '--require-tool=eslint@9.1.2').status, 2);
  assert.equal(JSON.parse(cli('deslop', '--require-tool=eslint@9.1.1', '--json').stdout).checks[0].status, 'skipped');
  assert.deepEqual(readdirSync(cwd), before);
});
