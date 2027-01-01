import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tools } from './tool-fixture.mjs';
import { selectRelevantContext } from '../lib/context.mjs';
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

test('context ranks explicit/query matches above alphabetical order, respects read-only, and invalidates cache', (t) => {
  const { cwd, write } = tools(t);
  mkdirSync(join(cwd, 'src'), { recursive: true });
  for (let i = 0; i < 65; i++) {
    write(`src/alpha_${String(i).padStart(2, '0')}.mjs`, `export function helper${i}() {}\n`);
  }
  write('src/zz_target_auth.mjs', 'export function refreshSessionToken() {}\n');
  write('src/zz_caller.mjs', "import { refreshSessionToken } from './zz_target_auth.mjs';\nexport const c = refreshSessionToken;\n");

  const ro = selectRelevantContext({ cwd, files: ['src/zz_target_auth.mjs'], query: 'refreshSessionToken auth', maxTokens: 120, readOnly: true });
  assert.equal(ro.files[0].path, 'src/zz_target_auth.mjs');
  assert.ok(ro.estimatedTokens <= 120);
  assert.ok(ro.omittedCount > 0);
  assert.equal(existsSync(join(cwd, '.kstack', 'cache', 'symbols.json')), false);

  mkdirSync(join(cwd, '.kstack'), { recursive: true });
  const first = selectRelevantContext({ cwd, files: ['src/zz_target_auth.mjs'], maxTokens: 200 });
  assert.equal(first.files[0].path, 'src/zz_target_auth.mjs');
  assert.ok(first.files.some((f) => f.path === 'src/zz_caller.mjs'));
  assert.equal(existsSync(join(cwd, '.kstack', 'cache', 'symbols.json')), true);

  // Update file and ensure cache invalidates for that file
  const target = join(cwd, 'src/zz_target_auth.mjs');
  writeFileSync(target, 'export function newRenamedSymbol() {}\n');
  const second = selectRelevantContext({ cwd, files: ['src/zz_target_auth.mjs'], maxTokens: 200 });
  assert.ok(second.files[0].symbols.includes('newRenamedSymbol'));

  // Committed repo: query-only ranking (no --files) and subdirectory invocation resolve repo root
  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[k];
  const git = (...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  writeFileSync(target, 'export function refreshSessionToken() {}\n');
  git('add', '.');
  git('commit', '-m', 'init');

  const queryOnly = selectRelevantContext({ cwd, query: 'refreshSessionToken auth', maxTokens: 120, readOnly: true });
  assert.equal(queryOnly.files[0].path, 'src/zz_target_auth.mjs');

  const subDir = join(cwd, 'src');
  write('src/zz_target_auth.mjs', 'export function refreshSessionToken() { return 1; }\n');
  const fromSub = selectRelevantContext({ cwd: subDir, maxTokens: 120, readOnly: true });
  assert.equal(fromSub.files[0].path, 'src/zz_target_auth.mjs');
});
