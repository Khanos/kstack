import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditWorktrees } from '../lib/worktree.mjs';
import { getKstackRoot, parseFlags } from '../lib/cli-utils.mjs';

function sandbox(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-flags-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[key];
  const cli = (...args) => spawnSync(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'), ...args],
    { cwd, env, encoding: 'utf8' });
  const git = (...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });
  return { cwd, cli, git };
}

test('boolean values are strict and never swallow a goal', () => {
  for (const [arg, expected] of [['--init', true], ['--init=true', true], ['--init=1', true],
    ['--init=false', false], ['--init=0', false]]) {
    const { flags, positional } = parseFlags([arg, 'false'], 'route');
    assert.equal(flags.init, expected);
    assert.deepEqual(positional, ['false']);
  }
  for (const arg of ['--init=yes', '--init=', '--init=FALSE', '--init=2']) {
    assert.throws(() => parseFlags([arg], 'route'));
  }
  assert.equal(parseFlags([], 'setup').flags.apply, false);
  assert.throws(() => parseFlags(['--init=false', '--init'], 'route'));
});

test('all engines reject unknown flags before executing', (t) => {
  const { cli } = sandbox(t);
  for (const cmd of ['doctor', 'triage', 'route', 'state', 'verify', 'deslop', 'unslop', 'repo-map', 'audit-skills',
    'worktree', 'blast-radius', 'pr-status', 'bench', 'spec-check', 'queue', 'eval', 'setup', 'skill-ci',
    'tamper', 'guard-bash', 'doc-check', 'diff-cov', 'mutant', 'crap', 'progress', 'gate', 'handoff', 'context']) {
    const res = cli(cmd, '--bad-flag');
    assert.equal(res.status, 2, cmd);
    assert.match(res.stderr, /Unknown flag: --bad-flag/, cmd);
  }
  assert.match(cli('setup', 'install', '--aply').stderr, /Did you mean --apply/);
});

test('typed values enforce ranges and preserve strings', () => {
  for (const [cmd, arg] of [['bench', '--runs=1.5'], ['bench', '--warmup=-1'], ['repo-map', '--max-files=0'],
    ['state', '--tier=3'], ['triage', '--files=-1'], ['verify', '--timeout-ms=2147483648'],
    ['skill-ci', '--max-tokens=NaN'], ['deslop', '--max-added='], ['verify', '--max-lines=1e2'],
    ['setup', '--target'], ['queue', '--branch='], ['route', '--constructor'], ['eval', '-x']]) {
    assert.throws(() => parseFlags([arg], cmd), arg);
  }
  assert.equal(parseFlags(['--warmup', '0'], 'bench').flags.warmup, 0);
  assert.equal(parseFlags(['--tier=0'], 'triage').flags.tier, 0);
  assert.equal(parseFlags(['--warn-budget'], 'skill-ci').flags['warn-budget'], true);
  assert.throws(() => parseFlags(['--strict-budget'], 'skill-ci'));
  assert.equal(parseFlags(['--files=a,b'], 'blast-radius').flags.files, 'a,b');
  assert.equal(parseFlags(['--text=a=b'], 'unslop').flags.text, 'a=b');
  assert.throws(() => parseFlags(['--base', '--fix'], 'deslop'));
});

test('child argv is opaque after the separator', (t) => {
  const args = ['npm', 'test', '--', '--watch=false', '-x', ''];
  for (const cmd of ['bench', 'verify']) {
    assert.deepEqual(parseFlags(['--json', '--', ...args], cmd).passthrough, args);
  }
  const { cli } = sandbox(t);
  const res = cli('verify', '--json', '--shell=false', '--', process.execPath, '-e',
    'console.log(JSON.stringify(process.argv.slice(1)))', '--', ...args);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(JSON.parse(res.stdout).output[0]), args);
});

test('false and invalid flags keep setup and route read-only', (t) => {
  const { cli, cwd } = sandbox(t);
  for (const [flag, code] of [['--apply=false', 0], ['--apply=0', 0], ['--apply=yes', 2], ['--aply', 2]]) {
    assert.equal(cli('setup', 'install', '--target', 'codex', flag).status, code);
    assert.ok(!existsSync(join(cwd, '.agents')));
  }
  assert.equal(cli('setup', 'install', '--apply', 'false').status, 2);
  assert.equal(cli('setup', 'install', '--apply', '--', 'false').status, 2);
  assert.ok(!existsSync(join(cwd, '.agents')));
  assert.equal(cli('route', '--init=false', 'Add rate limiter').status, 0);
  assert.ok(!existsSync(join(cwd, '.kstack')));
});

test('disabled fix and prune preserve files and a merged worktree', (t) => {
  const { cli, cwd, git } = sandbox(t);
  git('init', '-b', 'main');
  const file = join(cwd, 'demo.js');
  writeFileSync(file, 'export const a = 1;\n');
  git('add', 'demo.js');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-m', 'fixture');
  git('worktree', 'add', '-b', 'merged', 'linked');
  const dirty = 'debugger;\nexport const a = 1;\n';
  writeFileSync(file, dirty);
  assert.equal(cli('deslop', '--fix=false').status, 1);
  assert.equal(readFileSync(file, 'utf8'), dirty);
  const dry = cli('worktree', 'prune', '--apply=false', '--json');
  assert.equal(dry.status, 0);
  assert.equal(JSON.parse(dry.stdout).actions[0].dryRun, true);
  assert.equal(cli('worktree', 'prune', '--apply', 'false').status, 2);
  assert.ok(existsSync(join(cwd, 'linked', 'demo.js')));
});

test('worktree prune protects ignored, locked, current and unreadable worktrees', (t) => {
  const { cwd, git, cli } = sandbox(t);
  git('init', '-b', 'main');
  writeFileSync(join(cwd, '.gitignore'), 'local.env\n');
  git('add', '.gitignore');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-m', 'fixture');
  for (const name of ['ignored', 'locked', 'bad', 'clean']) git('worktree', 'add', '-b', name, name);
  git('worktree', 'lock', 'locked');
  writeFileSync(join(cwd, 'ignored', 'local.env'), 'local');
  writeFileSync(join(cwd, '.git', 'worktrees', 'bad', 'index'), 'invalid');
  const audit = JSON.parse(cli('worktree', 'audit', '--json').stdout);
  assert.deepEqual(auditWorktrees(join(cwd, 'clean')).safeToPrune, []);
  assert.deepEqual(audit.safeToPrune.map((w) => w.branch), ['clean']);
  assert.equal(audit.worktrees.find((w) => w.branch === 'bad').classification, 'unknown-keep');
  assert.equal(cli('worktree', 'prune', '--apply', '--base', 'absent').status, 2);
  assert.ok(existsSync(join(cwd, 'clean')));
  assert.equal(cli('worktree', 'prune', '--apply').status, 0);
  assert.ok(!existsSync(join(cwd, 'clean')));
  for (const name of ['ignored', 'locked', 'bad']) assert.ok(existsSync(join(cwd, name)));
});
