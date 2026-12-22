import { tools } from './tool-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getKstackRoot } from '../lib/cli-utils.mjs';
import { analyzeDiffText, applySafeFixes } from '../lib/deslop.mjs';

function fixture(t, original) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-fixes-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  for (const key of Object.keys(env)) {
    if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|CONFIG_GLOBAL)$/.test(key)) delete env[key];
  }
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' });
  const file = 'demo file.js';
  const write = (value) => writeFileSync(join(cwd, file), value);
  const read = () => readFileSync(join(cwd, file), 'utf8');
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  write(original);
  git('add', file);
  const cli = (...args) => spawnSync(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'),
    'deslop', '--fix', ...args], { cwd, env, encoding: 'utf8' });
  return { cwd, git, file, write, read, cli };
}

test('deslop previews multiple hunks and edits only added lines once', (t) => {
  const original = 'debugger;\nconst existing = 1;   \n';
  const { write, read, cli } = fixture(t, original);
  const dirty = '  debugger;  \n' + original + '  const last = 2;  \n';
  write(dirty);
  const preview = cli('--dry-run');
  assert.equal(preview.status, 1);
  assert.match(preview.stdout, /demo file.js:1.*debugger/);
  assert.match(preview.stdout, /demo file.js:4.*whitespace/);
  assert.equal(read(), dirty);
  const plan = JSON.parse(cli('--dry-run', '--json').stdout);
  assert.deepEqual(plan.fixes, { proposed: 2, applied: 0, skipped: 0, conflicts: 0 });
  assert.equal(read(), dirty);
  const result = cli('--json');
  assert.equal(result.status, 0, result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.fixes.applied, 2);
  assert.deepEqual(report.fixed, [{ file: 'demo file.js', changes: 2 }]);
  assert.equal(read(), original + '  const last = 2;\n');
  assert.equal(JSON.parse(cli('--json').stdout).fixes.proposed, 0);
  assert.equal(read(), original + '  const last = 2;\n');
});

test('staged fixes fail before writes and default fixes preserve the index', (t) => {
  const { write, read, cli, git, file } = fixture(t, 'debugger;\n');
  const staged = git('show', ':' + file);
  write(staged + 'const value = 2;   \n');
  const before = read();
  const rejected = cli('--staged');
  assert.equal(rejected.status, 2);
  assert.match(rejected.stderr, /--staged.*--fix/);
  assert.equal(read(), before);
  assert.equal(git('show', ':' + file), staged);
  assert.equal(cli().status, 0);
  assert.equal(read(), staged + 'const value = 2;\n');
  assert.equal(git('show', ':' + file), staged);
});

test('preserves BOM, mixed line endings, indentation and absent final newline', (t) => {
  const { write, read, cli } = fixture(t, 'old');
  write('\uFEFFdebugger;\r\n\tconst x = 1; \r\nconst y = 2;\nconst z = 3;  ');
  assert.equal(cli().status, 0);
  assert.equal(read(), '\uFEFF\tconst x = 1;\r\nconst y = 2;\nconst z = 3;');
  write('const y = 2;\r\ndebugger;');
  assert.equal(cli().status, 0);
  assert.equal(read(), 'const y = 2;');
});

test('stale findings are conflicts and other lines retain concurrent edits', (t) => {
  const { cwd, write, read, git } = fixture(t, 'before\n');
  write('debugger;\nconst x = 2;   \n');
  const plans = [];
  analyzeDiffText(git('diff', '-U0'), { plans });
  write('const newer = 3;  \nconst x = 2;   \n');
  const report = applySafeFixes(plans, cwd);
  assert.deepEqual(report.fixes, { proposed: 2, applied: 1, skipped: 1, conflicts: 1 });
  assert.equal(read(), 'const newer = 3;  \nconst x = 2;\n');
});

test('console calls stay findings and do not trigger unrelated fixes', (t) => {
  const { write, read, cli } = fixture(t, 'debugger;\n');
  const dirty = 'debugger;\nconsole.debug(42);\n';
  write(dirty);
  const result = cli('--json');
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).fixes.proposed, 0);
  assert.equal(read(), dirty);
});

test('quoted paths and plus-prefixed source lines retain correct positions', (t) => {
  const { cwd, git, cli } = fixture(t, 'original\n');
  const name = 'quoted"file.js';
  const full = join(cwd, name);
  writeFileSync(full, 'original\n');
  git('add', name);
  writeFileSync(full, '++counter;\ndebugger;\nconst x = 1;   \n');
  const result = cli('--json');
  assert.equal(result.status, 0, result.stdout);
  assert.equal(readFileSync(full, 'utf8'), '++counter;\nconst x = 1;\n');
});

test('test file debugger removal requires explicit opt-in', (t) => {
  const { cwd, git, cli } = fixture(t, 'original\n');
  const name = 'example.test.js';
  const full = join(cwd, name);
  writeFileSync(full, 'original\n');
  git('add', name);
  writeFileSync(full, 'debugger;\noriginal\n');
  assert.equal(cli().status, 0);
  assert.equal(readFileSync(full, 'utf8'), 'debugger;\noriginal\n');
  assert.equal(cli('--include-tests').status, 0);
  assert.equal(readFileSync(full, 'utf8'), 'original\n');
});

test('Ruff failures never appear clean and locations come from the diagnostic', (t) => {
  const { cli, git, write, fake } = tools(t);
  for (const f of ['a.py', 'b.py']) {
    write(f, 'x = 0\n');
    git('add', f);
    write(f, 'x = 1\n');
  }
  const lint = () => cli('deslop', '--with-linter', '--json', '--warn');
  fake('ruff', 'console.error("invalid configuration");process.exit(2)', 'ruff 0.9.0');
  const error = lint();
  assert.equal(error.status, 2);
  assert.equal(JSON.parse(error.stdout).clean, false);
  fake('ruff', 'console.log(JSON.stringify([{filename:"b.py",location:{row:27},code:"F401",message:"unused"}]));process.exit(1)', 'ruff 0.9.0');
  const report = JSON.parse(lint().stdout);
  const { file, line, rule } = report.findings[0];
  assert.deepEqual([file, line, rule], ['b.py', 27, 'F401']);
});
