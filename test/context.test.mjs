import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tools } from './tool-fixture.mjs';
import { analyzeProse } from '../lib/unslop.mjs';
import { buildRepoMap, formatRepoMap } from '../lib/repo-map.mjs';
import { filterVerifyOutput } from '../lib/verify.mjs';

test('map distinguishes exact bounds from omitted files, symbols and deep directories', (t) => {
  const { cwd, write } = tools(t);
  const map = () => buildRepoMap(cwd, { maxFiles: 1, symbols: true });
  const code = Array.from({ length: 9 }, (_, i) => 'export const a' + i + ' = 1;');
  write('a.js', code.slice(0, 8).join('\n'));
  assert.ok(map().scan.complete);
  write('a.js', code.join('\n'));
  assert.ok(map().files[0].symbolsTruncated);
  assert.match(formatRepoMap(map()), /symbol limit/);
  mkdirSync(join(cwd, 'b/c/d/e/f'), { recursive: true });
  assert.ok(map().scan.depthLimited);
  write('z.js', '');
  assert.ok(map().scan.fileLimitReached);
});

test('prose excludes Markdown examples and preserves surrounding line numbers', () => {
  const text = ['~~~~js', 'robust', '~~~', 'robust', '~~~~', '    robust',
    '> ```', '> robust', '> ```', 'Run ``robust`code``', 'robust `robust`'].join('\n');
  assert.deepEqual(analyzeProse(text).findings.map((f) => f.line), [11]);
});

test('Spec Kit tasks and requirements distinguish checkboxes, mentions and evidence', (t) => {
  const { cli, write, cwd } = tools(t);
  write('tasks.md', '- [X] T001 [P] Create endpoint\n- **FR-002**: Require a name\n~~~\n- [X] T003 ignored\n~~~');
  write('test.js', '// T001');
  write('results.tap', 'TAP version 13\nok 1 - [FR-002] name\n1..1\n');
  const res = cli('spec-check', 'tasks.md', '--spec-kit', '--tests', cwd, '--results', 'results.tap', '--json');
  assert.equal(res.status, 1);
  assert.deepEqual(JSON.parse(res.stdout).rows.map((r) => [r.id, r.declared, r.referencedInTests, r.covered]),
    [['T001', true, true, false], ['FR-002', false, false, true]]);
});

test('replay retains compiler locations, failed pytest identifiers and assertions', () => {
  const ts = 'app.ts(1,1): error TS2322: bad type\n  detail\n/lib/lib.es5.d.ts\n/lib/lib.dom.d.ts';
  const py = 'demo.py::test_pass PASSED\n>  assert x\nE  assert False\ndemo.py:4: AssertionError\nFAILED demo.py::test_check';
  for (const [raw, cmd, expected] of [[ts, ['tsc'], ['TS2322', 'app.ts(1,1)', 'detail']],
    [py, ['python', '-m', 'pytest'], ['demo.py::test_check', 'E  assert False', 'demo.py:4']]]) {
    const filtered = filterVerifyOutput(raw, 1, 40, cmd).join('\n');
    for (const key of expected) assert.ok(filtered.includes(key));
    assert.doesNotMatch(filtered, /PASSED|lib.dom/);
  }
});
