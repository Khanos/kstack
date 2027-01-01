import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getKstackRoot } from '../lib/cli-utils.mjs';
import { parseDiff, isTouched } from '../lib/diff.mjs';
import { analyzeTamper, extractSourceComments } from '../lib/tamper.mjs';
import { detectHookBypass } from '../lib/guard-bash.mjs';
import { analyzeDocLinks, scanNativeSecrets, redactSensitiveText } from '../lib/doc-check.mjs';
import { analyzeDiffCoverage, validLcov } from '../lib/diff-cov.mjs';
import { runMutant } from '../lib/mutant.mjs';

function makeRepo(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'kstack-qg-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[k];
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
  const cli = (args, opts = {}) =>
    spawnSync(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'), ...args], {
      cwd,
      env,
      encoding: 'utf8',
      ...opts,
    });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  return { cwd, git, cli };
}

test('diff parser tracks added, removed, hunks, touched lines, and deletions', () => {
  const raw = [
    'diff --git a/src/a.js b/src/a.js',
    '--- a/src/a.js',
    '+++ b/src/a.js',
    '@@ -10,2 +10,2 @@',
    '-const x = 1;',
    '+const x = 2;',
    'diff --git a/test/old.test.js b/test/old.test.js',
    '--- a/test/old.test.js',
    '+++ /dev/null',
    '@@ -1,1 +0,0 @@',
    '-test("old", () => {});',
  ].join('\n');
  const changes = parseDiff(raw);
  assert.equal(changes.size, 2);
  assert.equal(changes.get('src/a.js').added.get(10), 'const x = 2;');
  assert.equal(changes.get('src/a.js').removed.get(10), 'const x = 1;');
  assert.equal(isTouched(changes.get('src/a.js'), 9, 11), true);
  assert.equal(isTouched(changes.get('src/a.js'), 1, 5), false);
  assert.equal(changes.get('test/old.test.js').deleted, true);
});

test('tamper detects deleted tests, skips, assertion weakening, mocks, and ignores renamed tests or strings', (t) => {
  const { cwd } = makeRepo(t);
  mkdirSync(join(cwd, 'src'), { recursive: true });
  writeFileSync(
    join(cwd, 'src/app.js'),
    [
      'const fake = "// eslint-disable";',
      '// eslint-disable-next-line',
      'export const val = 1;',
    ].join('\n')
  );

  const raw = [
    'diff --git a/test/gone.test.js b/test/gone.test.js',
    '--- a/test/gone.test.js',
    '+++ /dev/null',
    '@@ -1,1 +0,0 @@',
    '-test("removed file", () => {});',
    'diff --git a/test/app.test.js b/test/app.test.js',
    '--- a/test/app.test.js',
    '+++ b/test/app.test.js',
    '@@ -1,2 +1,2 @@',
    '-test("calculates total price correctly", () => {',
    '+test("calculates total price accurately", () => {',
    '@@ -10,2 +10,2 @@',
    '-assert.equal(result, 42);',
    '+assert.ok(result);',
    '@@ -20,0 +20,2 @@',
    '+test.' + 'skip("broken case", () => {});',
    '+vi.' + 'mock("./db");',
    'diff --git a/src/app.js b/src/app.js',
    '--- a/src/app.js',
    '+++ b/src/app.js',
    '@@ -1,0 +1,2 @@',
    '+const fake = "// eslint-disable";',
    '+// eslint-disable-next-line',
  ].join('\n');

  const changes = parseDiff(raw);
  const res = analyzeTamper(changes, { cwd });
  const rules = res.findings.map((f) => f.rule);

  assert.equal(res.clean, false);
  assert.ok(rules.includes('tamper/test-deleted'), 'flags deleted test file');
  assert.ok(rules.includes('tamper/test-skipped'), 'flags test.skip');
  assert.ok(rules.includes('tamper/assertion-weakened'), 'flags equal -> ok weakening');
  assert.equal(
    res.findings.filter((f) => f.rule === 'tamper/inline-suppression').length,
    1,
    'flags real comment suppression but ignores string literal'
  );
  assert.equal(
    res.findings.filter((f) => f.rule === 'tamper/test-deleted').length,
    1,
    'renamed test block is not flagged as deleted'
  );
  assert.ok(res.notes.some((n) => n.includes('tamper/mock-added')));

  // Bypass marker accepts test-deleted, never strong->weak assertion weakening
  const withBypass = analyzeTamper(changes, { cwd, commitMessages: 'refactor\nqg:test-removed replaced by e2e' });
  assert.ok(!withBypass.findings.some((f) => f.rule === 'tamper/test-deleted'));
  assert.ok(withBypass.findings.some((f) => f.rule === 'tamper/assertion-weakened'));

  // Comment extractor sanity check
  const comments = extractSourceComments('const s = "// not a comment";\n// real comment\n');
  assert.equal(comments.length, 1);
  assert.equal(comments[0].line, 2);
});

test('guard-bash flags git hook bypasses and supports CLI + PreToolUse stdin contract', (t) => {
  for (const bad of [
    'git commit --no-verify -m "wip"',
    'git commit -n -m "wip"',
    'git commit -anm "wip"',
    'git push --no-verify',
    'git -c core.hooksPath=/dev/null commit -m "wip"',
    'git config core.hooksPath /tmp/empty',
    'FOO=1 env git commit --no-verify',
  ]) {
    assert.ok(detectHookBypass(bad), `should flag: ${bad}`);
  }
  for (const ok of [
    'git commit -m "never pass --no-verify"',
    'git push origin main',
    'echo "git commit -n"',
    'git status',
  ]) {
    assert.equal(detectHookBypass(ok), '', `should allow: ${ok}`);
  }

  const { cli } = makeRepo(t);
  assert.equal(cli(['guard-bash', 'git commit --no-verify']).status, 1);
  assert.equal(cli(['guard-bash', 'git commit --no-verify', '--warn']).status, 0);
  assert.equal(cli(['guard-bash', 'git status']).status, 0);

  const hookPayload = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -n -m "x"' } });
  const hookRes = cli(['guard-bash', '--stdin'], { input: hookPayload });
  assert.equal(hookRes.status, 0);
  const parsed = JSON.parse(hookRes.stdout);
  assert.match(parsed.hookSpecificOutput.additionalContext, /RED FLAG/);

  // Antigravity camelCase PreToolUse contract
  const agyFlagged = cli(['guard-bash', '--stdin', '--harness', 'auto'], {
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit --no-verify -m "x"' } } }),
  });
  assert.equal(agyFlagged.status, 0);
  assert.equal(JSON.parse(agyFlagged.stdout).decision, 'ask');

  const agyBlock = cli(['guard-bash', '--stdin', '--block'], {
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git push --no-verify' } } }),
  });
  assert.equal(JSON.parse(agyBlock.stdout).decision, 'deny');

  const agyAllow = cli(['guard-bash', '--stdin'], {
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git status' } } }),
  });
  assert.deepEqual(JSON.parse(agyAllow.stdout), { decision: 'allow' });

  // Cursor beforeShellExecution contract
  const cursorFlagged = cli(['guard-bash', '--stdin'], {
    input: JSON.stringify({ hook_event_name: 'beforeShellExecution', command: 'git commit -n -m "x"' }),
  });
  assert.equal(JSON.parse(cursorFlagged.stdout).permission, 'ask');

  const cursorClean = cli(['guard-bash', '--stdin'], {
    input: JSON.stringify({ hook_event_name: 'beforeShellExecution', command: 'npm test' }),
  });
  assert.equal(JSON.parse(cursorClean.stdout).permission, 'allow');

  // --block responses for Claude, Cursor, invalid harness, and Antigravity malformed JSON
  const claudeBlock = cli(['guard-bash', '--stdin', '--block'], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit --no-verify' } }),
  });
  assert.equal(claudeBlock.status, 0);
  assert.equal(JSON.parse(claudeBlock.stdout).hookSpecificOutput.permissionDecision, 'deny');

  const cursorBlock = cli(['guard-bash', '--stdin', '--block'], {
    input: JSON.stringify({ hook_event_name: 'beforeShellExecution', command: 'git commit --no-verify' }),
  });
  assert.equal(cursorBlock.status, 0);
  assert.equal(JSON.parse(cursorBlock.stdout).permission, 'deny');

  const badHarness = cli(['guard-bash', '--stdin', '--harness', 'unknown'], { input: '{}' });
  assert.equal(badHarness.status, 2);

  const agyBadJson = cli(['guard-bash', '--stdin', '--harness', 'antigravity', '--block'], { input: '{broken' });
  assert.equal(agyBadJson.status, 0);
  assert.equal(JSON.parse(agyBadJson.stdout).decision, 'deny');
});

test('doc-check flags broken doc paths, line bounds, missing symbols, deleted refs, and native secrets', (t) => {
  const { cwd, git } = makeRepo(t);
  mkdirSync(join(cwd, 'src'), { recursive: true });
  writeFileSync(join(cwd, 'src/real.js'), 'export function realHelper() { return 1; }\n');
  writeFileSync(join(cwd, 'src/old.js'), 'export const old = 1;\n');
  writeFileSync(join(cwd, 'README.md'), 'See `src/old.js`.\n');
  git('add', '.');
  git('commit', '-m', 'init');

  rmSync(join(cwd, 'src/old.js'));
  writeFileSync(
    join(cwd, 'README.md'),
    [
      'See `src/old.js`.',
      'Good ref: `src/real.js:1` and `realHelper()`.',
      'Missing path: `src/missing.js`.',
      'Bad line: `src/real.js:99`.',
      'Missing symbol: `ghostFunction()`.',
      '```js',
      '// `src/ignored-in-fence.js` and `ignoredSymbol()`',
      '```',
    ].join('\n')
  );

  const { cli } = makeRepo(t);
  const changes = parseDiff(git('diff', '-U0', 'HEAD', '--', '.'));
  const docRes = analyzeDocLinks(changes, { cwd });
  const rules = docRes.findings.map((f) => f.rule);
  assert.ok(rules.includes('doc/path'));
  assert.ok(rules.includes('doc/line'));
  assert.ok(rules.includes('doc/symbol'));
  assert.ok(rules.includes('doc/deleted'));
  assert.ok(!docRes.findings.some((f) => f.message.includes('ignored-in-fence')));

  // Native secret & machine-path scanning
  const fakeAws = 'AKIA' + 'IOSFODNN7EXAMPLE';
  const fakeHome = '/Users/' + 'sergey';
  const secretChanges = parseDiff(
    [
      'diff --git a/.env b/.env',
      '--- /dev/null',
      '+++ b/.env',
      '@@ -0,0 +1,1 @@',
      '+FOO=bar',
      'diff --git a/src/cfg.js b/src/cfg.js',
      '--- /dev/null',
      '+++ b/src/cfg.js',
      '@@ -0,0 +1,3 @@',
      `+const k = "${fakeAws}";`,
      `+const p = "${fakeHome}/code";`,
      `+const ok = "${fakeAws}"; // kstack:allow test fixture`,
    ].join('\n')
  );
  const sec = scanNativeSecrets(secretChanges);
  assert.ok(sec.findings.some((f) => f.rule === 'secret/env-file'));
  assert.ok(sec.findings.some((f) => f.rule === 'secret/token' && f.line === 1));
  assert.ok(sec.findings.some((f) => f.rule === 'secret/machine-path' && f.line === 2));
  assert.equal(sec.notes.length, 1);
  assert.equal(redactSensitiveText(`key=${fakeAws} ${fakeHome}/a`), 'key=[REDACTED] /[REDACTED]/a');

  // Smoke CLI on clean repo
  assert.equal(cli(['doc-check', '--json']).status, 0);
});

test('diff-cov validates LCOV and checks executable added-line coverage threshold', (t) => {
  const { cwd } = makeRepo(t);
  const lcovFile = join(cwd, 'lcov.info');
  writeFileSync(
    lcovFile,
    [
      'SF:src/math.js',
      'DA:1,2',
      'DA:2,1',
      'DA:3,0',
      'end_of_record',
    ].join('\n')
  );
  assert.equal(validLcov(lcovFile), true);

  const badLcov = join(cwd, 'bad.lcov');
  writeFileSync(badLcov, 'SF:src/math.js\nDA:1,2\n');
  assert.equal(validLcov(badLcov), false);

  const changes = parseDiff(
    [
      'diff --git a/src/math.js b/src/math.js',
      '--- /dev/null',
      '+++ b/src/math.js',
      '@@ -0,0 +1,3 @@',
      '+export function add(a, b) {',
      '+  if (a < 0) return 0;',
      '+  return a + b;',
    ].join('\n')
  );

  const failRes = analyzeDiffCoverage(changes, lcovFile, { cwd, minPercent: 80 });
  assert.equal(failRes.pass, false);
  assert.equal(failRes.covered, 2);
  assert.equal(failRes.total, 3);
  assert.deepEqual(failRes.uncovered, ['src/math.js:3']);

  const passRes = analyzeDiffCoverage(changes, lcovFile, { cwd, minPercent: 60 });
  assert.equal(passRes.pass, true);
});

test('mutant kills/survives mutations, restores bytes, and recovers dead-pid crash state', async (t) => {
  const { cwd, git } = makeRepo(t);
  mkdirSync(join(cwd, 'src'), { recursive: true });
  mkdirSync(join(cwd, 'test'), { recursive: true });
  const srcPath = join(cwd, 'src/calc.mjs');
  const origContent = 'export function add(a, b) { return a + b; }\nexport function unused(x) { return x + 1; }\n';
  writeFileSync(srcPath, origContent);
  writeFileSync(
    join(cwd, 'test/calc.test.mjs'),
    `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from '../src/calc.mjs';\ntest('add', () => { assert.equal(add(2, 3), 5); });\n`
  );
  git('add', '.');
  git('commit', '-m', 'init');

  // 1. Killed mutant (exit 0) + exact byte restore + lock cleaned
  const killed = await runMutant({
    cwd,
    file: 'src/calc.mjs',
    find: 'return a + b;',
    replace: 'return a - b;',
    tests: ['test/calc.test.mjs'],
  });
  assert.equal(killed.code, 0, killed.line);
  assert.equal(killed.status, 'killed');
  assert.equal(readFileSync(srcPath, 'utf8'), origContent);
  assert.equal(existsSync(join(cwd, '.kstack/mutant/lock')), false);

  // 2. Survived mutant (exit 1) + exact byte restore
  const survived = await runMutant({
    cwd,
    file: 'src/calc.mjs',
    find: 'return x + 1;',
    replace: 'return x + 2;',
    tests: ['test/calc.test.mjs'],
  });
  assert.equal(survived.code, 1, survived.line);
  assert.equal(survived.status, 'survived');
  assert.equal(readFileSync(srcPath, 'utf8'), origContent);

  // 3. Dead-pid leftover crash recovery restores file before running next mutant
  const lockDir = join(cwd, '.kstack/mutant/lock');
  mkdirSync(lockDir, { recursive: true });
  const mutatedBytes = Buffer.from(origContent.replace('return a + b;', 'return a * b;'));
  const origBytes = Buffer.from(origContent);
  writeFileSync(srcPath, mutatedBytes);
  writeFileSync(join(lockDir, 'calc.mjs.orig'), origBytes);
  writeFileSync(
    join(lockDir, 'owner.json'),
    JSON.stringify({
      pid: 999999,
      started_at: new Date().toISOString(),
      repo: cwd,
      file: 'src/calc.mjs',
      original_sha256: createHash('sha256').update(origBytes).digest('hex'),
      mutant_sha256: createHash('sha256').update(mutatedBytes).digest('hex'),
    })
  );

  const recovered = await runMutant({
    cwd,
    file: 'src/calc.mjs',
    find: 'return a + b;',
    replace: 'return a - b;',
    tests: ['test/calc.test.mjs'],
  });
  assert.equal(recovered.code, 0, recovered.line);
  assert.equal(readFileSync(srcPath, 'utf8'), origContent);
});
