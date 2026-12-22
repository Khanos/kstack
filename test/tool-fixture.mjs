import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { getKstackRoot } from '../lib/cli-utils.mjs';

export function tools(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-tools-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, 'node_modules/.bin');
  mkdirSync(bin, { recursive: true });
  const env = { ...process.env, HOME: cwd, PATH: cwd + ':/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' };
  for (const key of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR)$/.test(key)) delete env[key];
  const git = (...args) => execFileSync('git', args, { cwd, env });
  git('init', '-q');
  const write = (file, text) => writeFileSync(join(cwd, file), text);
  const cli = (...args) => spawnSync(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'), ...args],
    { cwd, env, encoding: 'utf8' });
  function fake(tool, body, version = '1.2.3') {
    const file = join(['eslint', 'biome'].includes(tool) ? bin : cwd, tool);
    writeFileSync(file, '#!' + process.execPath + '\nif (process.argv[2] === "--version") {' +
      'console.log(' + JSON.stringify(version) + ');process.exit(0)}\n' + body, { mode: 0o755 });
    return file;
  }
  return { cwd, cli, git, write, fake, env };
}
