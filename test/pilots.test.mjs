import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tools } from './tool-fixture.mjs';
import { analyzeBlastRadius } from '../lib/blast-radius.mjs';
import { rgFiles } from '../scripts/rg-files.mjs';

test('ripgrep pilot matches file limits, hidden files, ignored files and partial risk',
  { skip: !process.env.KSTACK_TEST_RG }, (t) => {
    const { cwd, write } = tools(t);
    write('.gitignore', 'ignored.js\n');
    write('.caller.js', 'import "./target";');
    write('ignored.js', 'import "@/target";');
    write('target.js', '');
    write('caller.test.js', 'require("./target")');
    write('node_modules/ignored.js', '');
    mkdirSync(join(cwd, 'z'));
    for (let i = 0; i < 797; i++) write('z/' + i + '.js', '');
    const scan = (max, list) => analyzeBlastRadius(['target.js'], cwd, max, list);
    for (const max of [800, 801]) {
      const expected = scan(max);
      assert.equal(expected.scan.truncated, max === 800);
      assert.equal(expected.risk, 'unknown');
      assert.deepEqual(scan(max, rgFiles), expected);
    }
    if (process.getuid?.() !== 0) {
      chmodSync(join(cwd, 'target.js'), 0);
      assert.equal(scan(801).scan.complete, false);
      assert.deepEqual(scan(801, rgFiles), scan(801));
      chmodSync(join(cwd, 'z'), 0);
      try {
        assert.equal(scan(801).scan.complete, false);
        assert.throws(() => scan(801, rgFiles), /rg scan failed/);
      } finally {
        chmodSync(join(cwd, 'z'), 0o700);
      }
    }
  });

test('real Gitleaks scans staged config but excludes unstaged markers',
  { skip: !process.env.KSTACK_TEST_GITLEAKS }, (t) => {
    const { cli, git, write, env } = tools(t);
    env.PATH = process.env.KSTACK_TEST_GITLEAKS + ':' + env.PATH;
    env.GITLEAKS_CONFIG_TOML = '[[rules]]\nid="fixture"\ndescription="test"\nregex="KSTACK_FIXTURE_[0-9]+"';
    const scan = () => cli('deslop', '--staged', '--secret-scan', '--json');
    write('.env', 'clean\n');
    git('add', '.env');
    write('.env', 'token="KSTACK_FIXTURE_1234"\n');
    assert.equal(scan().status, 0);
    git('add', '.env');
    write('.env', 'clean\n');
    const result = scan();
    assert.equal(result.status, 1, result.stdout);
    assert.doesNotMatch(result.stdout + result.stderr, /KSTACK_FIXTURE/);
    assert.equal(JSON.parse(result.stdout).findings[0].file, '.env');
  });
