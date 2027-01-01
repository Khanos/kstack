import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getKstackRoot } from '../lib/cli-utils.mjs';
import { checkVerificationFreshness } from '../lib/freshness.mjs';
import { readState } from '../lib/state.mjs';

function makeRepo(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-fresh-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[k];
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
  const cli = (...args) => spawnSync(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'), ...args], {
    cwd, env, encoding: 'utf8',
  });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  writeFileSync(join(cwd, 'app.mjs'), 'export const v = 1;\n');
  git('add', '.');
  git('commit', '-m', 'init');
  return { cwd, git, cli };
}

test('freshness transitions unverified -> fresh -> stale on source edit, ignores .kstack edits', (t) => {
  const { cwd, cli } = makeRepo(t);
  assert.equal(cli('state', 'init', '--playbook', 'bug-fix', '--goal', 'Fresh check').status, 0);
  assert.equal(cli('state', 'freshness').status, 1);

  const failVerify = cli('verify', '--', process.execPath, '-e', 'process.exit(1)');
  assert.equal(failVerify.status, 1);
  assert.equal(cli('state', 'freshness').status, 1);

  const passVerify = cli('verify', '--', process.execPath, '-e', 'console.log("1 passed")');
  assert.equal(passVerify.status, 0);
  assert.equal(cli('state', 'freshness').status, 0);

  // Editing .kstack/ does not invalidate freshness
  mkdirSync(join(cwd, '.kstack'), { recursive: true });
  writeFileSync(join(cwd, '.kstack', 'scratch.txt'), 'note');
  assert.equal(checkVerificationFreshness(readState(cwd), cwd).status, 'fresh');

  // Marking done with --require-fresh succeeds while fresh
  assert.equal(cli('state', 'step', '4', 'done', '--require-fresh').status, 0);

  // 1-byte source edit invalidates freshness and blocks --require-fresh
  writeFileSync(join(cwd, 'app.mjs'), 'export const v = 2;\n');
  const stale = cli('state', 'freshness', '--json');
  assert.equal(stale.status, 1);
  const parsed = JSON.parse(stale.stdout);
  assert.equal(parsed.status, 'stale');
  assert.ok(parsed.changedSince.includes('app.mjs'));
  assert.equal(cli('state', 'step', '4', 'done', '--require-fresh').status, 1);
});
