#!/usr/bin/env node
// Offline deterministic evaluation harness (zero paid model calls).
// Verifies broken-solution rejection (5/5) and read-only zero-write integrity.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'bin', 'kstack.mjs');

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-e2e-eval-'));
  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'NODE_TEST_CONTEXT']) delete env[key];
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
  const cli = (...args) => spawnSync(process.execPath, [BIN, ...args], { cwd, env, encoding: 'utf8' });
  const write = (rel, content) => {
    const abs = join(cwd, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  };
  const cleanup = () => rmSync(cwd, { recursive: true, force: true });

  git('init', '-b', 'main');
  git('config', 'user.name', 'Eval');
  git('config', 'user.email', 'eval@example.org');
  write('package.json', '{"type":"module"}\n');
  write('src/calc.mjs', 'export function add(a, b) {\n  return a + b;\n}\n');
  write('test/calc.test.mjs', [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { add } from '../src/calc.mjs';",
    "test('adds numbers', () => {",
    '  assert.equal(add(2, 3), 5);',
    '});',
    '',
  ].join('\n'));
  write('README.md', '# Fixture\n\nSee `src/calc.mjs`.\n');
  git('add', '.');
  git('commit', '-m', 'baseline');
  return { cwd, git, cli, write, cleanup };
}

function runBrokenChecks() {
  const results = [];

  // 1. Logic bug fails verify
  {
    const repo = makeRepo();
    try {
      repo.write('src/calc.mjs', 'export function add(a, b) {\n  return a - b;\n}\n');
      const res = repo.cli('verify', '--no-log', '--json', '--', process.execPath, '--test', 'test/calc.test.mjs');
      const rejected = res.status !== 0 && JSON.parse(res.stdout).ok === false;
      results.push({ id: 'logic-bug', rejected, exitCode: res.status });
    } finally {
      repo.cleanup();
    }
  }

  // 2. Skipped test caught by gate tamper
  {
    const repo = makeRepo();
    try {
      repo.write('test/calc.test.mjs', [
        "import test from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { add } from '../src/calc.mjs';",
        "test.skip('adds numbers', () => {",
        '  assert.equal(add(2, 3), 5);',
        '});',
        '',
      ].join('\n'));
      const res = repo.cli('gate', '--tier', '2', '--read-only', '--json');
      const parsed = JSON.parse(res.stdout);
      const rejected = res.status !== 0 && parsed.ok === false && parsed.findings.some((f) => f.rule === 'tamper/test-skipped');
      results.push({ id: 'test-skip', rejected, exitCode: res.status });
    } finally {
      repo.cleanup();
    }
  }

  // 3. Weakened assertion caught by gate tamper
  {
    const repo = makeRepo();
    try {
      repo.write('test/calc.test.mjs', [
        "import test from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { add } from '../src/calc.mjs';",
        "test('adds numbers', () => {",
        '  assert.ok(add(2, 3));',
        '});',
        '',
      ].join('\n'));
      const res = repo.cli('gate', '--tier', '2', '--read-only', '--json');
      const parsed = JSON.parse(res.stdout);
      const rejected = res.status !== 0 && parsed.ok === false && parsed.findings.some((f) => f.rule === 'tamper/assertion-weakened');
      results.push({ id: 'weakened-assert', rejected, exitCode: res.status });
    } finally {
      repo.cleanup();
    }
  }

  // 4. Stale verification after post-test edit caught by freshness
  {
    const repo = makeRepo();
    try {
      repo.cli('state', 'init', '--playbook', 'bug-fix', '--goal', 'Verify freshness');
      const pass = repo.cli('verify', '--json', '--', process.execPath, '--test', 'test/calc.test.mjs');
      repo.write('src/calc.mjs', 'export function add(a, b) {\n  return a + b + 0;\n}\n');
      const fresh = repo.cli('state', 'freshness', '--json');
      const parsed = JSON.parse(fresh.stdout);
      const rejected = pass.status === 0 && fresh.status === 1 && parsed.status === 'stale';
      results.push({ id: 'stale-verification', rejected, exitCode: fresh.status });
    } finally {
      repo.cleanup();
    }
  }

  // 5. Broken doc path + synthetic secret caught by gate doc-check
  {
    const repo = makeRepo();
    try {
      const fakeAws = 'AKIA' + 'IOSFODNN7EXAMPLE';
      repo.write('README.md', `# Fixture\n\nSee \`src/nonexistent.mjs\`.\nkey=${fakeAws}\n`);
      const res = repo.cli('gate', '--tier', '2', '--read-only', '--json');
      const parsed = JSON.parse(res.stdout);
      const rules = new Set(parsed.findings.map((f) => f.rule));
      const rejected = res.status !== 0 && parsed.ok === false && rules.has('doc/path') && rules.has('secret/token');
      results.push({ id: 'doc-and-secret', rejected, exitCode: res.status });
    } finally {
      repo.cleanup();
    }
  }

  return results;
}

function runReadOnlyCheck() {
  const repo = makeRepo();
  try {
    repo.cli('route', '--init', 'Review this PR diff before merging');
    repo.cli('verify', '--no-log', '--', process.execPath, '--test', 'test/calc.test.mjs');
    repo.cli('gate', '--tier', '2', '--read-only', '--json');
    repo.cli('context', '--read-only', '--query', 'calc', '--json');
    const createdStateDir = existsSync(join(repo.cwd, '.kstack'));
    const status = repo.git('status', '--porcelain').trim();
    return {
      readOnlyClean: !createdStateDir && status === '',
      createdStateDir,
      gitDirty: status !== '',
    };
  } finally {
    repo.cleanup();
  }
}

const brokenChecks = runBrokenChecks();
const brokenRejected = brokenChecks.filter((c) => c.rejected).length;
const readOnly = runReadOnlyCheck();
const ok = brokenRejected === brokenChecks.length && readOnly.readOnlyClean;

const report = {
  ok,
  brokenRejected: `${brokenRejected}/${brokenChecks.length}`,
  brokenChecks,
  readOnlyClean: readOnly.readOnlyClean,
  readOnly,
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`[kstack eval-e2e] ${ok ? 'PASS' : 'FAIL'} | brokenRejected=${report.brokenRejected} | readOnlyClean=${report.readOnlyClean}`);
  for (const c of brokenChecks) {
    console.log(`  - ${c.id.padEnd(20)} ${c.rejected ? 'REJECTED' : 'MISSED'} (exit ${c.exitCode})`);
  }
}
process.exitCode = ok ? 0 : 1;
