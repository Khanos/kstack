import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execute } from '../lib/adapters.mjs';
import { tools } from './tool-fixture.mjs';

function jsFixture(t) {
  const box = tools(t);
  for (const file of ['a.js', 'b.js']) {
    box.write(file, 'a();\n');
    box.git('add', file);
    box.write(file, 'b();\n');
  }
  return box;
}

test('absence, malformed reports and process failures are distinct', (t) => {
  const { cli, fake, cwd } = jsFixture(t);
  const run = () => cli('deslop', '--with-linter', '--json');
  const absent = JSON.parse(run().stdout);
  assert.equal(absent.checks[0].fallback, 'native');
  assert.equal(absent.checks[0].status, 'unavailable');
  for (const body of ['console.log("bad")', 'console.log("{}")', 'process.kill(process.pid, "SIGTERM")',
    'process.stdout.write("x".repeat(9000000))','console.log(\'{"diagnostics":[]}\');process.exitCode=1']) {
    fake('biome', body);
    const res = run();
    assert.equal(res.status, 2);
    assert.equal(JSON.parse(res.stdout).checks[0].status, 'error');
  }
  assert.equal(execute(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], cwd, 50).error, 'ETIMEDOUT');
});

test('JS linter preference, exact requirement and locations', (t) => {
  const { cli, fake } = jsFixture(t);
  fake('eslint', 'console.log(JSON.stringify([{filePath:"a.js",messages:[]},{filePath:"b.js",messages:[{line:3,ruleId:"rule",message:"error"}]}]))');
  const run = (...args) => cli('deslop', '--json', '--with-linter', ...args);
  assert.equal(JSON.parse(run().stdout).findings[0].line, 3);
  fake('biome', 'console.log(JSON.stringify({diagnostics:[{category:"lint/test",message:"test",location:{path:"b.js",start:{line:4}}}]}))');
  const report = JSON.parse(run().stdout);
  assert.deepEqual(report.findings.map((f) => [f.tool, f.file, f.line]), [['biome', 'b.js', 4]]);
  assert.equal(JSON.parse(run('--require-tool=eslint@1.2.3').stdout).findings[0].tool, 'eslint');
  assert.equal(run('--require-tool=eslint@2.0.0', '--warn').status, 2);
  assert.equal(run('--staged').status, 2);
  assert.equal(run('--fix', '--dry-run', '--require-tool=biome@1.2.3').status, 2);
  assert.equal(cli('deslop', '--with-linter=false', '--require-tool=biome@1.2.3').status, 2);
  assert.deepEqual(JSON.parse(run('--fix', '--dry-run').stdout).checks, []);
  assert.deepEqual(JSON.parse(cli('deslop', '--with-linter=false', '--json').stdout).checks, []);
});

test('staged scan includes config, strips raw output and native snippets even on failure', (t) => {
  const { cwd, git, cli, write, fake } = tools(t);
  write('.env', 'KSTACK_MARKER\n');
  write('demo.js', 'console.log("KSTACK_MARKER");\n');
  git('add', '.env', 'demo.js');
  write('.env', 'UNSTAGED_MARKER\n');
  const scan = (...args) => cli('deslop', '--secret-scan', '--staged', ...args);
  assert.equal(cli('deslop', '--secret-scan').status, 2);
  fake('gitleaks', [
    'if (!process.argv.includes("--staged")) process.exit(2)',
    'console.error("KSTACK_MARKER")',
    'console.log(JSON.stringify([{File:".env",StartLine:1,RuleID:"fixture",Secret:"KSTACK_MARKER"}]))',
    'process.exitCode=23',
  ].join('\n'));
  for (const res of [scan(), scan('--json')]) {
    assert.equal(res.status, 1);
    assert.doesNotMatch(res.stdout + res.stderr, /MARKER/);
    assert.match(res.stdout, /\.env/);
  }
  fake('gitleaks', 'console.error("KSTACK_MARKER");process.exit(1)');
  const failure = scan('--warn');
  assert.equal(failure.status, 2);
  assert.doesNotMatch(failure.stdout + failure.stderr, /MARKER/);
  assert.ok(!existsSync(join(cwd, '.kstack')));
});

test('a failed required version check blocks fixes before any edit', (t) => {
  const { cli, fake, cwd, write } = jsFixture(t);
  fake('eslint', 'process.exit(1)', 'v9.1.1');
  write('a.js', 'debugger;\n');
  const res = cli('deslop', '--fix', '--require-tool=eslint@9.1.0', '--json');
  assert.equal(res.status, 2);
  assert.equal(JSON.parse(res.stdout).fixes.applied, 0);
  assert.equal(readFileSync(join(cwd, 'a.js'), 'utf8'), 'debugger;\n');
});
