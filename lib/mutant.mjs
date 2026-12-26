// Single-mutation test verifier with guaranteed byte-for-byte restore & crash recovery
// (ported from smixs/code-quality, MIT).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { parseFlags, runGit, UsageError } from './cli-utils.mjs';
import { analyzeBlastRadius } from './blast-radius.mjs';

class MutantError extends Error {}

const SHA256_RE = /^[0-9a-f]{64}$/;
const RUNNERS = ['node', 'bun', 'vitest', 'py'];
const realFs = { writeFile: (path, bytes) => writeFileSync(path, bytes) };

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const errorOutcome = (why) => ({ code: 2, status: 'error', line: `MUTANT ERROR: ${why}`, failing: null });
const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

// ---- test runner summary parsing (node, bun, vitest, pytest)

function sumMatches(log, re) {
  const hits = [...log.matchAll(re)];
  return hits.length ? hits.reduce((sum, hit) => sum + Number(hit[1]), 0) : null;
}

function countInLine(line, word) {
  return Number(new RegExp(`(\\d+) ${word}`).exec(line)?.[1] ?? 0);
}

const SUMMARY_PARSERS = {
  node: (log) => {
    const ran = sumMatches(log, /^ℹ tests (\d+)$/gm) ?? sumMatches(log, /^# tests (\d+)$/gm);
    const failed = sumMatches(log, /^ℹ fail (\d+)$/gm) ?? sumMatches(log, /^# fail (\d+)$/gm);
    return ran === null || failed === null ? null : { ran, failed };
  },
  bun: (log) => {
    const pass = sumMatches(log, /^\s*(\d+) pass$/gm);
    const failed = sumMatches(log, /^\s*(\d+) fail$/gm);
    if (pass === null && failed === null) return null;
    return { ran: sumMatches(log, /^Ran (\d+) tests? across/gm) ?? (pass ?? 0) + (failed ?? 0), failed: failed ?? 0 };
  },
  vitest: (log) => {
    const lines = [...log.matchAll(/^\s*Tests\s+(.+)$/gm)]
      .map((hit) => hit[1].trim())
      .filter((line) => line.startsWith('no tests') || /\(\d+\)/.test(line));
    if (!lines.length) return null;
    return lines.reduce(
      (sum, line) => ({
        ran: sum.ran + countInLine(line, 'passed') + countInLine(line, 'failed'),
        failed: sum.failed + countInLine(line, 'failed'),
      }),
      { ran: 0, failed: 0 }
    );
  },
  py: (log) => {
    const lines = [...log.matchAll(/^[= ]*(no tests ran|(?:\d+ [a-z]+(?:, )?)+) in [\d.]+s\b/gm)].map((hit) => hit[1]);
    if (!lines.length) return null;
    return lines.reduce(
      (sum, line) => {
        const failed = countInLine(line, 'failed') + countInLine(line, 'errors?');
        return { ran: sum.ran + countInLine(line, 'passed') + failed, failed: sum.failed + failed };
      },
      { ran: 0, failed: 0 }
    );
  },
};

export function parseTestSummary(log) {
  const clean = String(log || '').replace(/\x1b\[[0-9;]*m/g, '');
  for (const runner of RUNNERS) {
    const counts = SUMMARY_PARSERS[runner](clean);
    if (counts) return { runner, ...counts };
  }
  return { error: 'no node, bun, vitest or pytest test summary in the log' };
}

// ---- filesystem & lock state helpers

function stateOf(cwd) {
  const out = join(cwd, '.kstack');
  const dir = join(out, 'mutant');
  const lock = join(dir, 'lock');
  return { out, dir, lock, owner: join(lock, 'owner.json'), orig: (file) => join(lock, `${basename(file)}.orig`) };
}

function regularInRepo(cwd, abs, shown) {
  if (!existsSync(abs)) throw new MutantError(`file not found: ${shown}`);
  const stat = lstatSync(abs);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new MutantError(`not a regular file: ${shown}`);
  const rel = relative(realpathSync(cwd), realpathSync(abs)).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new MutantError(`file is outside the repo: ${shown}`);
  return rel;
}

function isUtf8Text(bytes) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return !bytes.includes(0);
  } catch {
    return false;
  }
}

function countOccurrences(buf, find) {
  let count = 0;
  for (let at = buf.indexOf(find); at >= 0; at = buf.indexOf(find, at + 1)) count++;
  return count;
}

function regularSha(abs) {
  try {
    const stat = lstatSync(abs);
    return stat.isFile() && !stat.isSymbolicLink() ? sha256(readFileSync(abs)) : '';
  } catch {
    return '';
  }
}

function realOrEmpty(path) {
  try {
    return realpathSync(path);
  } catch {
    return '';
  }
}

function validOwner(value) {
  if (!value || typeof value !== 'object') return false;
  const strings = ['repo', 'file', 'started_at'].every((k) => typeof value[k] === 'string');
  const shas = [value.original_sha256, value.mutant_sha256].every((s) => typeof s === 'string' && SHA256_RE.test(s));
  return Number.isInteger(value.pid) && value.pid > 0 && strings && shas;
}

function readOwner(state) {
  try {
    const owner = JSON.parse(readFileSync(state.owner, 'utf8'));
    return validOwner(owner) ? owner : null;
  } catch {
    return null;
  }
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function writeAtomic(path, bytes) {
  writeFileSync(`${path}.tmp`, bytes);
  renameSync(`${path}.tmp`, path);
}

function restoreBytes(abs, original, fsImpl) {
  try {
    fsImpl.writeFile(abs, original);
    return regularSha(abs) === sha256(original);
  } catch {
    return false;
  }
}

function removeState(state) {
  const files = existsSync(state.lock) ? readdirSync(state.lock).map((name) => join(state.lock, name)) : [];
  const ordered = [...files.filter((p) => p === state.owner), ...files.filter((p) => p !== state.owner)];
  for (const path of [...ordered, state.lock]) {
    try {
      rmSync(path, { recursive: true, force: true });
    } catch {
      throw new MutantError(`cannot remove mutant state ${path}`);
    }
  }
  try {
    rmdirSync(state.dir);
  } catch {
    // non-empty or already removed
  }
}

function recoverLeftover(cwd, state, fsImpl) {
  if (!existsSync(state.lock)) return;
  const owner = readOwner(state);
  if (!owner) {
    const orig = readdirSync(state.lock).find((n) => n.endsWith('.orig'));
    throw new MutantError(`malformed mutant state ${state.owner}; original at ${orig ? join(state.lock, orig) : '(none)'}`);
  }
  if (pidAlive(owner.pid)) throw new MutantError(`another mutant is running (pid ${owner.pid})`);
  if (realOrEmpty(owner.repo) !== realOrEmpty(cwd)) {
    throw new MutantError(`leftover mutant state names another repo (${owner.repo}); state kept at ${state.lock}`);
  }
  if (isAbsolute(owner.file) || normalize(owner.file) !== owner.file || owner.file.startsWith('..')) {
    throw new MutantError(`leftover mutant state names invalid path (${owner.file}); state kept at ${state.lock}`);
  }
  const abs = resolve(cwd, owner.file);
  if (existsSync(abs)) regularInRepo(cwd, abs, owner.file);
  const orig = state.orig(owner.file);
  const current = regularSha(abs);
  if (current === owner.original_sha256) {
    removeState(state);
    return;
  }
  if (current !== owner.mutant_sha256) {
    throw new MutantError(`target changed after dead mutant process; original kept at ${orig}`);
  }
  const bytes = existsSync(orig) ? readFileSync(orig) : Buffer.alloc(0);
  if (sha256(bytes) !== owner.original_sha256 || !restoreBytes(abs, bytes, fsImpl)) {
    throw new MutantError(`restore failed, original at ${orig}`);
  }
  removeState(state);
}

function acquireLock(cwd, state, target) {
  mkdirSync(state.dir, { recursive: true });
  try {
    mkdirSync(state.lock);
  } catch {
    throw new MutantError(`another mutant is running (pid ${readOwner(state)?.pid ?? 'unknown'})`);
  }
  try {
    const owner = {
      pid: process.pid,
      started_at: new Date().toISOString(),
      repo: cwd,
      file: target.rel,
      original_sha256: sha256(target.original),
      mutant_sha256: sha256(target.mutant),
    };
    writeAtomic(state.orig(target.rel), target.original);
    writeAtomic(state.owner, Buffer.from(JSON.stringify(owner)));
  } catch (err) {
    rmSync(state.lock, { recursive: true, force: true });
    throw new MutantError(`cannot write mutant state in ${state.lock}: ${err.message}`);
  }
}

function defaultTestCmd(cwd, tests) {
  if (tests.every((t) => t.endsWith('.py'))) return 'pytest -q {files}';
  const pkgPath = join(cwd, 'package.json');
  if (existsSync(pkgPath)) {
    const pkg = readFileSync(pkgPath, 'utf8');
    if (pkg.includes('"vitest"')) return 'npx vitest run {files}';
  }
  return 'node --test {files}';
}

function runShellCommand(cmd, cwd, timeoutMs) {
  let child;
  let timedOut = false;
  let killed = false;
  let timer = null;
  const chunks = [];

  const done = new Promise((resolveDone) => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    child = spawn(cmd, { cwd, env, shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => chunks.push(d));
    timer = setTimeout(() => {
      timedOut = true;
      killGroup();
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolveDone({ code: code ?? 1, timedOut, output: Buffer.concat(chunks).toString('utf8') });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolveDone({ code: 1, timedOut: false, output: err.message });
    });
  });

  function killGroup() {
    if (killed || !child?.pid) return;
    killed = true;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // already dead
      }
    }
  }

  return { done, kill: killGroup };
}

export async function runMutant({
  cwd = process.cwd(),
  file,
  find,
  replace,
  tests = [],
  cmd = '',
  timeoutMs = 60_000,
  fsImpl = realFs,
} = {}) {
  try {
    if (!file || find === undefined || replace === undefined) {
      throw new MutantError('usage: kstack mutant --file <path> --find <exact> --replace <text> [--test <a,b>] [--cmd "<cmd>"]');
    }
    if (!find) throw new MutantError('--find is empty');
    if (find === replace) throw new MutantError('--find and --replace are identical');
    if ([file, find, replace, ...tests].some((a) => String(a).includes('\0'))) {
      throw new MutantError('an argument contains a NUL byte');
    }

    const state = stateOf(cwd);
    recoverLeftover(cwd, state, fsImpl);

    const abs = resolve(cwd, file);
    const rel = regularInRepo(cwd, abs, file);
    const original = readFileSync(abs);
    if (!isUtf8Text(original)) throw new MutantError(`not a UTF-8 text file: ${rel}`);

    const stagedCheck = runGit(['diff', '--cached', '--quiet', '--', rel], cwd);
    if (!stagedCheck.ok) {
      throw new MutantError(`${rel} has staged changes; mutant guarantees worktree bytes only`);
    }

    const findBuf = Buffer.from(find);
    const count = countOccurrences(original, findBuf);
    if (count !== 1) throw new MutantError(`find text occurs ${count} times in ${rel}, expected exactly 1`);
    const at = original.indexOf(findBuf);
    const mutant = Buffer.concat([original.subarray(0, at), Buffer.from(replace), original.subarray(at + findBuf.length)]);
    const target = { abs, rel, original, mutant };

    let selectedTests = tests;
    if (!selectedTests.length) {
      const blast = analyzeBlastRadius([rel], cwd);
      selectedTests = blast.impactedTests;
    }
    if (!selectedTests.length) {
      throw new MutantError(`no impacted tests found for ${rel}; pass --test <path>`);
    }
    for (const t of selectedTests) {
      regularInRepo(cwd, resolve(cwd, t), t);
    }

    const template = cmd || defaultTestCmd(cwd, selectedTests);
    const renderedCmd = template.includes('{files}')
      ? template.replaceAll('{files}', selectedTests.map(shq).join(' '))
      : template;
    const porcelainBefore = runGit(['status', '--porcelain', '--', rel], cwd).stdout;

    acquireLock(cwd, state, target);

    let signal = null;
    let activeRun = null;
    const onSig = (name, code) => () => {
      signal ??= { name, code };
      activeRun?.kill();
    };
    const onInt = onSig('SIGINT', 130);
    const onTerm = onSig('SIGTERM', 143);
    process.on('SIGINT', onInt);
    process.on('SIGTERM', onTerm);

    let outcome;
    let keepState = false;
    try {
      // 1. Preflight on original bytes
      activeRun = runShellCommand(renderedCmd, cwd, timeoutMs);
      const pre = await activeRun.done;
      if (signal) {
        outcome = { code: signal.code, status: 'interrupted', line: `MUTANT ERROR: interrupted by ${signal.name}, ${rel} restored`, failing: null };
      } else if (pre.timedOut) {
        outcome = errorOutcome(`original tests timed out after ${timeoutMs}ms`);
      } else {
        const preSummary = parseTestSummary(pre.output);
        if (pre.code !== 0 || (!('error' in preSummary) && (preSummary.failed > 0 || preSummary.ran === 0))) {
          outcome = errorOutcome(`original tests failed or ran 0 tests (exit ${pre.code})`);
        } else if (regularSha(abs) !== sha256(original)) {
          keepState = true;
          outcome = errorOutcome(`${rel} changed during preflight; target and state kept`);
        } else {
          // 2. Write mutant and run tests
          fsImpl.writeFile(abs, mutant);
          if (signal) {
            outcome = { code: signal.code, status: 'interrupted', line: `MUTANT ERROR: interrupted by ${signal.name}, ${rel} restored`, failing: null };
          } else {
            activeRun = runShellCommand(renderedCmd, cwd, timeoutMs);
            const runRes = await activeRun.done;
            if (signal) {
              outcome = { code: signal.code, status: 'interrupted', line: `MUTANT ERROR: interrupted by ${signal.name}, ${rel} restored`, failing: null };
            } else if (runRes.timedOut) {
              outcome = errorOutcome(`mutated run timed out after ${timeoutMs}ms`);
            } else {
              const summary = parseTestSummary(runRes.output);
              const label = selectedTests.join(' ');
              if (!('error' in summary)) {
                if (summary.failed > 0) {
                  outcome = { code: 0, status: 'killed', line: `MUTANT KILLED: ${summary.failed} failing test(s) in ${label}`, failing: summary.failed };
                } else if (runRes.code === 0 && summary.ran > 0) {
                  outcome = { code: 1, status: 'survived', line: `MUTANT SURVIVED: ${label} passed with the mutant`, failing: 0 };
                } else if (summary.ran === 0) {
                  outcome = errorOutcome(`no test ran in ${label}`);
                } else {
                  outcome = errorOutcome(`tests exited ${runRes.code} without a failing test`);
                }
              } else if (runRes.code !== 0) {
                outcome = { code: 0, status: 'killed', line: `MUTANT KILLED: tests exited ${runRes.code} in ${label}`, failing: 1 };
              } else {
                outcome = { code: 1, status: 'survived', line: `MUTANT SURVIVED: ${label} exited 0 with the mutant`, failing: 0 };
              }
            }
          }
        }
      }
    } finally {
      process.off('SIGINT', onInt);
      process.off('SIGTERM', onTerm);
      if (!keepState) {
        const current = regularSha(abs);
        if (current !== sha256(original) && current !== sha256(mutant)) {
          outcome = errorOutcome(`${rel} is neither original nor mutant; state kept at ${state.lock}`);
        } else {
          if (current !== sha256(original) && !restoreBytes(abs, original, fsImpl)) {
            outcome = errorOutcome(`restore failed; original at ${state.orig(rel)}`);
          } else {
            const porcelainAfter = runGit(['status', '--porcelain', '--', rel], cwd).stdout;
            if (porcelainAfter !== porcelainBefore) {
              outcome = errorOutcome(`restore cannot be proven: git status of ${rel} changed`);
            }
            try {
              mkdirSync(state.out, { recursive: true });
              appendFileSync(
                join(state.out, 'mutants.log'),
                `${JSON.stringify({ time: new Date().toISOString(), file: rel, find, replace, tests: selectedTests, status: outcome.status, failing: outcome.failing, pid: process.pid })}\n`
              );
            } catch {
              // logging is best-effort
            }
            removeState(state);
          }
        }
      }
    }

    return { ...outcome, file: rel, tests: selectedTests };
  } catch (err) {
    if (err instanceof MutantError) return errorOutcome(err.message);
    throw err;
  }
}

export async function runMutantCli(argv) {
  const { flags } = parseFlags(argv, 'mutant');
  if (!flags.file || flags.find === undefined || flags.replace === undefined) {
    throw new UsageError('Usage: kstack mutant --file <path> --find <exact> --replace <text> [--test a,b] [--cmd "<cmd>"] [--timeout-ms N] [--json]');
  }
  const root = runGit(['rev-parse', '--show-toplevel']);
  const cwd = root.ok && root.stdout ? root.stdout : process.cwd();
  const tests = flags.test ? flags.test.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const result = await runMutant({
    cwd,
    file: flags.file,
    find: flags.find,
    replace: flags.replace,
    tests,
    cmd: flags.cmd || '',
    timeoutMs: flags['timeout-ms'] ?? 60_000,
  });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(result.line);
  }
  return result.code;
}
