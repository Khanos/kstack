// Oxlint-powered cyclomatic complexity & CRAP score gate (adapted from smixs/code-quality, MIT).
// Formula (method A-exact-2): CRAP = cc^2 * (1 - cov)^3 + cc.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { execute, locateTool } from './adapters.mjs';
import { parseFlags, runGit, UsageError } from './cli-utils.mjs';
import { collectChanges, isTouched } from './diff.mjs';
import { parseLcov, validLcov } from './diff-cov.mjs';

const JS_TS_EXT_RE = /\.(?:[cm]?[jt]sx?)$/i;
const TEST_OR_SKIP_RE = /(\.d\.ts$|(^|\/)(test|tests|__tests__|fixtures|node_modules|dist|build|\.kstack)\/|\.(test|spec)\.[cm]?[jt]sx?$)/i;

export function computeCrap(cc, cov) {
  if (cov === null || cov === undefined) return null;
  const uncovered = 1 - Math.max(0, Math.min(1, cov));
  return Number((cc * cc * uncovered * uncovered * uncovered + cc).toFixed(2));
}

function lineOffset(source, targetLine) {
  if (targetLine <= 1) return 0;
  let line = 1;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n' && ++line === targetLine) return i + 1;
  }
  return source.length;
}

function lineAtOffset(source, offset) {
  let line = 1;
  const end = Math.min(offset, source.length);
  for (let i = 0; i < end; i++) {
    if (source[i] === '\n') line++;
  }
  return line;
}

// String/comment/template-aware brace & arrow-expression scanner from a function header offset.
export function findFunctionEndLine(source, startLine, startOffset = null) {
  let i = Number.isInteger(startOffset) && startOffset >= 0 ? startOffset : lineOffset(source, startLine);
  let line = lineAtOffset(source, i);
  let parenDepth = 0;
  let braceDepth = 0;
  let sawArrow = false;
  let inBody = false;

  const skipString = (quote) => {
    i++;
    while (i < source.length) {
      const c = source[i];
      if (c === '\\') {
        if (source[i + 1] === '\n') line++;
        i += 2;
        continue;
      }
      if (c === '\n') line++;
      if (c === quote) {
        i++;
        return;
      }
      i++;
    }
  };

  while (i < source.length) {
    const c = source[i];
    if (c === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i + 2);
      i = nl < 0 ? source.length : nl;
      continue;
    }
    if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const chunk = source.slice(i + 2, end < 0 ? source.length : end);
      line += (chunk.match(/\n/g) ?? []).length;
      i = end < 0 ? source.length : end + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      skipString(c);
      continue;
    }

    if (!inBody) {
      if (c === '(') parenDepth++;
      else if (c === ')' && parenDepth > 0) parenDepth--;
      else if (parenDepth === 0 && c === '=' && source[i + 1] === '>') {
        sawArrow = true;
        i += 2;
        continue;
      } else if (parenDepth === 0 && c === '{') {
        inBody = true;
        braceDepth = 1;
      } else if (sawArrow && parenDepth === 0 && (c === ';' || c === '\n')) {
        return line;
      }
    } else {
      if (c === '{') braceDepth++;
      else if (c === '}') {
        braceDepth--;
        if (braceDepth === 0) return line;
      }
    }

    if (c === '\n') line++;
    i++;
  }
  return line;
}

function parseComplexityMessage(message) {
  const msg = String(message || '');
  // Oxlint: "The cyclomatic complexity of function 'foo' is 7, which is higher than..."
  const ox = /complexity of (?:(?:async )?(?:arrow )?(?:function|method) )?(?:'([^']+)'|"([^"]+)")?\s*(?:is|of)\s+(\d+)/i.exec(msg);
  if (ox) return { name: ox[1] || ox[2] || '<anonymous>', cc: Number(ox[3]) };
  // ESLint-style: "Function 'foo' has a complexity of 7."
  const es = /^(.*?) has a complexity of (\d+)/i.exec(msg);
  if (es) return { name: es[1].replace(/^.*?'([^']+)'.*$/, '$1').trim() || '<anonymous>', cc: Number(es[2]) };
  // Fallback: any "complexity ... N"
  const fb = /complexity[^0-9]*(\d+)/i.exec(msg);
  return fb ? { name: '<anonymous>', cc: Number(fb[1]) } : null;
}

export function attachNestedRanges(fns) {
  for (const fn of fns) {
    fn.nested = fns
      .filter((other) => other !== fn && other.file === fn.file && other.start > fn.start && other.end <= fn.end)
      .map((other) => [other.start, other.end]);
  }
  return fns;
}

export function parseOxlintComplexity(
  report,
  cwd = process.cwd(),
  readSource = (abs) => (existsSync(abs) ? readFileSync(abs, 'utf8') : '')
) {
  if (!report || !Array.isArray(report.diagnostics)) {
    throw new UsageError('Invalid oxlint JSON output');
  }
  const sourceCache = new Map();
  const fns = [];

  for (const diag of report.diagnostics) {
    const code = String(diag.code || '');
    if (code !== 'eslint(complexity)' && code !== 'complexity') continue;
    const parsed = parseComplexityMessage(diag.message);
    if (!parsed || !Number.isFinite(parsed.cc)) continue;
    const abs = resolve(cwd, diag.filename || '');
    const rel = relative(cwd, abs).replace(/\\/g, '/');
    if (!rel || rel.startsWith('..')) continue;
    const span = diag.labels?.[0]?.span ?? {};
    const start = Number.isInteger(span.line) && span.line >= 1 ? span.line : 1;
    let source = sourceCache.get(abs);
    if (source === undefined) {
      source = readSource(abs);
      sourceCache.set(abs, source);
    }
    const end = source ? findFunctionEndLine(source, start, span.offset) : start;
    fns.push({
      file: rel,
      name: parsed.name,
      start,
      end: Math.max(start, end),
      cc: parsed.cc,
      nested: [],
      cov: null,
      crap: null,
    });
  }

  return attachNestedRanges(fns);
}

export function computeFunctionCoverage(fn, fileLcov) {
  if (!fileLcov) return 0;
  let total = 0;
  let covered = 0;
  for (const [line, hits] of fileLcov) {
    if (line <= fn.start || line > fn.end) continue;
    if (fn.nested.some(([s, e]) => line >= s && line <= e)) continue;
    total++;
    if (hits > 0) covered++;
  }
  return total ? covered / total : 0;
}

export function runOxlintComplexity(files, cwd = process.cwd()) {
  const bin = locateTool('oxlint', cwd);
  if (!bin) {
    throw new UsageError('oxlint not found in node_modules/.bin or PATH. Install it (e.g. `npm i -D oxlint`) to run `kstack crap`.');
  }
  if (!files.length) return [];

  const tmpDir = mkdtempSync(join(tmpdir(), 'kstack-oxlint-'));
  const cfgPath = join(tmpDir, 'oxlint.json');
  writeFileSync(cfgPath, JSON.stringify({ rules: { complexity: ['warn', { max: 0 }] } }));

  try {
    const res = execute(bin, ['-c', cfgPath, '--format', 'json', ...files.map((f) => './' + f)], cwd, 60_000);
    if (res.error) throw new UsageError(`oxlint failed: ${res.error}`);
    if (res.code !== 0 && res.code !== 1) throw new UsageError(`oxlint exited ${res.code}`);
    const report = JSON.parse(res.stdout);
    return parseOxlintComplexity(report, cwd);
  } catch (err) {
    if (err instanceof UsageError) throw err;
    throw new UsageError(`oxlint complexity parse failed: ${err.message}`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function evaluateCrap(fns, { changes = null, lcov = null, maxCc = 10, maxCrap = 30, all = false } = {}) {
  const evaluated = [];
  const findings = [];

  for (const fn of fns) {
    if (!all && changes && !isTouched(changes.get(fn.file), fn.start, fn.end)) continue;
    const cov = lcov ? computeFunctionCoverage(fn, lcov.get(fn.file)) : null;
    const crap = computeCrap(fn.cc, cov);
    const entry = {
      file: fn.file,
      name: fn.name,
      start: fn.start,
      end: fn.end,
      cc: fn.cc,
      cov: cov === null ? null : Number((cov * 100).toFixed(1)),
      crap,
    };
    evaluated.push(entry);

    if (fn.cc > maxCc) {
      findings.push({
        rule: 'crap/cc',
        severity: 'error',
        file: fn.file,
        line: fn.start,
        message: `${fn.name} has cyclomatic complexity ${fn.cc} (max ${maxCc})`,
      });
    }
    if (crap !== null && crap > maxCrap) {
      findings.push({
        rule: 'crap/score',
        severity: 'error',
        file: fn.file,
        line: fn.start,
        message: `${fn.name} has CRAP ${crap} (cc=${fn.cc}, cov=${entry.cov}%, max ${maxCrap})`,
      });
    }
  }

  return {
    clean: findings.length === 0,
    maxCc,
    maxCrap,
    totalFunctions: fns.length,
    evaluatedFunctions: evaluated.length,
    findings,
    functions: evaluated,
  };
}

export function runCrapCli(argv) {
  const { flags, positional } = parseFlags(argv, 'crap');
  const root = runGit(['rev-parse', '--show-toplevel']);
  const cwd = root.ok && root.stdout ? root.stdout : process.cwd();
  const maxCc = flags['max-cc'] ?? 10;
  const maxCrap = flags['max-crap'] ?? 30;
  const lcovArg = flags.lcov || positional[0] || '';

  let lcov = null;
  if (lcovArg) {
    const lcovPath = resolve(cwd, lcovArg);
    if (!existsSync(lcovPath)) throw new UsageError(`LCOV file not found: ${lcovArg}`);
    if (!validLcov(lcovPath)) throw new UsageError(`Invalid or empty LCOV file: ${lcovArg}`);
    lcov = parseLcov(lcovPath, cwd);
  }

  let files;
  let changes = null;
  if (flags.all) {
    const ls = runGit(['-c', 'core.quotePath=false', 'ls-files'], cwd);
    files = (ls.ok ? ls.stdout.split('\n') : [])
      .map((s) => s.trim())
      .filter((f) => f && JS_TS_EXT_RE.test(f) && !TEST_OR_SKIP_RE.test(f) && existsSync(join(cwd, f)));
  } else {
    changes = collectChanges({ cwd, staged: flags.staged, base: flags.base || null });
    files = [...changes.entries()]
      .filter(([f, diff]) => !diff.deleted && JS_TS_EXT_RE.test(f) && !TEST_OR_SKIP_RE.test(f) && existsSync(join(cwd, f)))
      .map(([f]) => f);
  }

  const fns = runOxlintComplexity(files, cwd);
  const result = evaluateCrap(fns, { changes, lcov, maxCc, maxCrap, all: flags.all });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const status = result.clean ? 'CLEAN' : flags.warn ? 'WARN' : 'FAIL';
    console.log(
      `[kstack crap] ${status} | functions=${result.evaluatedFunctions} | findings=${result.findings.length} | bar: cc<=${maxCc}${lcov ? `, crap<=${maxCrap}` : ''}`
    );
    for (const f of result.findings) {
      console.log(`  ${f.severity.toUpperCase()} [${f.rule}] ${f.file}:${f.line} — ${f.message}`);
    }
  }

  if (!result.clean && !flags.warn) return 1;
  return 0;
}
