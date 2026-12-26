// Diff-scoped LCOV executable line coverage checker (ported from smixs/code-quality, MIT).
import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parseFlags, runGit, UsageError } from './cli-utils.mjs';
import { collectChanges } from './diff.mjs';

const DA_LINE = /^DA:\d+,\d+(?:,[^,\s]+)?$/;
const SOURCE_EXT_RE = /\.(js|mjs|cjs|jsx|ts|tsx|mts|cts|py|go|rs|rb|java|kt|cs|swift|php|cpp|cc|c|h|dart)$/i;
const TEST_FILE_RE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]*\.py$|_test\.(py|go|rs)$/i;

export function validLcov(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return false;
  }
  let open = false;
  let hasDa = false;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trimEnd();
    if (line.startsWith('SF:')) {
      if (open) return false;
      open = true;
    } else if (line === 'end_of_record') {
      if (!open) return false;
      open = false;
    } else if (line.startsWith('DA:')) {
      if (!open || !DA_LINE.test(line)) return false;
      hasDa = true;
    }
  }
  return hasDa && !open;
}

export function parseLcov(path, cwd = process.cwd()) {
  const byFile = new Map();
  let cur = null;
  for (const rawLine of readFileSync(path, 'utf8').split('\n')) {
    const line = rawLine.trimEnd();
    if (line.startsWith('SF:')) {
      const rel = relative(cwd, resolve(cwd, line.slice(3).trim())).replace(/\\/g, '/');
      if (!byFile.has(rel)) byFile.set(rel, new Map());
      cur = byFile.get(rel);
    } else if (line === 'end_of_record') {
      cur = null;
    } else if (cur && line.startsWith('DA:')) {
      const parts = line.slice(3).split(',');
      const ln = Number(parts[0]);
      const hits = Number(parts[1]);
      cur.set(ln, (cur.get(ln) ?? 0) + hits);
    }
  }
  return byFile;
}

function isSourceFile(file) {
  return SOURCE_EXT_RE.test(file) && !TEST_FILE_RE.test(file);
}

export function analyzeDiffCoverage(changes, lcovPath, { cwd = process.cwd(), minPercent = 80, requireAllFiles = false } = {}) {
  if (!existsSync(lcovPath)) {
    throw new UsageError(`LCOV file not found: ${lcovPath}`);
  }
  if (!validLcov(lcovPath)) {
    throw new UsageError(`Invalid or empty LCOV file: ${lcovPath}`);
  }

  const coverage = parseLcov(lcovPath, cwd);
  const sources = [...changes.entries()]
    .filter(([file, diff]) => !diff.deleted && isSourceFile(file))
    .map(([file]) => file);

  const missingFiles = sources.filter((file) => !coverage.has(file));
  const executable = [];
  for (const file of sources) {
    const fileCov = coverage.get(file);
    if (!fileCov) continue;
    const diff = changes.get(file);
    for (const line of diff.added.keys()) {
      if (fileCov.has(line)) {
        executable.push({ file, line, hits: fileCov.get(line) });
      }
    }
  }

  const total = executable.length;
  const covered = executable.filter((x) => x.hits > 0).length;
  const percent = total ? (covered / total) * 100 : 100;
  const uncovered = executable.filter((x) => x.hits === 0).map((x) => `${x.file}:${x.line}`);
  const belowThreshold = percent < minPercent;
  const missingFailure = requireAllFiles && missingFiles.length > 0;
  const pass = !belowThreshold && !missingFailure;

  return {
    pass,
    percent: Number(percent.toFixed(1)),
    minPercent,
    covered,
    total,
    uncovered: uncovered.slice(0, 20),
    uncoveredTotal: uncovered.length,
    missingFiles,
  };
}

export function runDiffCovCli(argv) {
  const { flags, positional } = parseFlags(argv, 'diff-cov');
  const root = runGit(['rev-parse', '--show-toplevel']);
  const cwd = root.ok && root.stdout ? root.stdout : process.cwd();
  const lcovArg = flags.lcov || positional[0];
  if (!lcovArg) {
    throw new UsageError('Usage: kstack diff-cov <lcov.info> [--min 80] [--staged] [--base <rev>] [--require-all] [--warn] [--json]');
  }
  const minPercent = flags.min ?? 80;
  if (minPercent > 100) {
    throw new UsageError('--min must be between 0 and 100');
  }

  const changes = collectChanges({ cwd, staged: flags.staged, base: flags.base || null });
  const result = analyzeDiffCoverage(changes, resolve(cwd, lcovArg), {
    cwd,
    minPercent,
    requireAllFiles: flags['require-all'],
  });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const status = result.pass ? 'PASS' : flags.warn ? 'WARN' : 'FAIL';
    console.log(
      `[kstack diff-cov] ${status} | ${result.percent}% (${result.covered}/${result.total} executable added lines, min ${result.minPercent}%)`
    );
    if (result.uncovered.length) {
      console.log(`  uncovered: ${result.uncovered.join(', ')}`);
    }
    if (result.missingFiles.length) {
      console.log(`  missing from lcov: ${result.missingFiles.join(', ')}`);
    }
  }

  if (!result.pass && !flags.warn) return 1;
  return 0;
}
