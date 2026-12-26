// Deterministic test-tampering detector (ported from smixs/code-quality, MIT).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { parseFlags, runGit } from './cli-utils.mjs';
import { collectChanges } from './diff.mjs';

const LANGS = [
  {
    id: 'ts',
    name: 'JS/TS',
    exts: new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts']),
    testRe: /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/i,
    hashComments: false,
    test: [/(?<![.\w$])(?:it|test|describe)\s*\(/],
    assert: [/\bexpect\s*\(/, /\bassert(?:\.[A-Za-z]+)?\s*\(/],
    skip: [/\.(?:skip|todo)\s*\(/, /\b(?:xit|xdescribe)\s*\(/],
    only: [/\.only\s*\(/, /\b(?:fit|fdescribe)\s*\(/],
    mock: [/\b(?:vi|jest)\.mock\s*\(/, /\bmock\.module\s*\(/, /\bsinon\.stub\s*\(/],
  },
  {
    id: 'py',
    name: 'Python',
    exts: new Set(['.py']),
    testRe: /(^|\/)tests?\/|(^|\/)test_[^/]*\.py$|_test\.py$/i,
    hashComments: true,
    test: [/^\s*(?:async\s+)?def\s+test_\w+\s*\(/],
    assert: [/^\s*assert\b/, /\bself\.assert[A-Z]\w*\s*\(/, /\bpytest\.raises\s*\(/],
    skip: [/@pytest\.mark\.(?:skip|skipif|xfail)\b/, /@unittest\.skip\b/, /\bpytest\.(?:skip|xfail)\s*\(/],
    only: [],
    mock: [/\bmonkeypatch\.setattr\s*\(/, /@patch\s*\(/, /\bmocker\.patch\s*\(/, /\bunittest\.mock\.patch\s*\(/],
  },
  {
    id: 'go',
    name: 'Go',
    exts: new Set(['.go']),
    testRe: /_test\.go$/i,
    hashComments: false,
    test: [/^\s*func\s+Test\w+\s*\(/],
    assert: [/\bt\.(?:Error|Errorf|Fatal|Fatalf|Fail|FailNow)\s*\(/, /\b(?:assert|require)\.[A-Z]\w*\s*\(/],
    skip: [/\bt\.(?:Skip|Skipf|SkipNow)\s*\(/],
    only: [],
    mock: [],
  },
  {
    id: 'rust',
    name: 'Rust',
    exts: new Set(['.rs']),
    testRe: /(^|\/)tests\/|_test\.rs$/i,
    hashComments: false,
    test: [/#\[(?:tokio::)?test\]/],
    assert: [/\bassert(?:_eq|_ne)?!\s*\(/],
    skip: [/#\[ignore\b/],
    only: [],
    mock: [],
  },
];

const CALL_WEAKENINGS = [
  {
    strong: /\bassert\.(?:equal|strictEqual|deepEqual|deepStrictEqual|notEqual)\s*\(/,
    weak: /\bassert(?:\.ok)?\s*\(/,
  },
  {
    strong: /\bexpect\s*\([\s\S]*?\)\s*\.(?:toEqual|toBe|toStrictEqual|toMatchObject)\s*\(/,
    weak: /\bexpect\s*\([\s\S]*?\)\s*\.(?:toBeTruthy|toBeDefined|not\.toBeNull|not\.toBeUndefined)\s*\(/,
  },
  {
    strong: /\b(?:\w+\.)?(?:assertEqual|assertDictEqual|assertListEqual)\s*\(/,
    weak: /\b(?:\w+\.)?(?:assertTrue|assertIsNotNone)\s*\(/,
  },
];

const MOCK_MODULE_PATTERNS = [
  /\b(?:vi|jest)\.mock\s*\(\s*["'`]([^"'`]+)["'`]/,
  /\bmock\.module\s*\(\s*["'`]([^"'`]+)["'`]/,
  /\bmonkeypatch\.setattr\s*\(\s*["'`]([^"'`]+)["'`]/,
  /@patch\s*\(\s*["'`]([^"'`]+)["'`]/,
  /\bmocker\.patch\s*\(\s*["'`]([^"'`]+)["'`]/,
];

const ESLINT_GATE_RULES = new Set([
  'complexity',
  'sonarjs/cognitive-complexity',
  'max-depth',
  'max-params',
  'max-lines-per-function',
]);
const AST_GATE_RULES = new Set(['empty-catch', 'catch-only-logs', 'textual-test']);
const FEWER_ASSERTIONS = 'fewer assertions in hunk';

function langForFile(file) {
  const ext = extname(file).toLowerCase();
  return LANGS.find((l) => l.exts.has(ext)) || null;
}

function isTestFile(file, lang = langForFile(file)) {
  return Boolean(lang && lang.testRe.test(file));
}

function matchesAny(patterns, line) {
  return patterns.some((re) => re.test(line));
}

function activeTestHeader(line) {
  return line
    .replace(/\b(test|it|describe)\.(?:skip|todo|only)\s*\(/, '$1(')
    .replace(/\b(?:xit|fit)\s*\(/, 'it(')
    .replace(/\bxdescribe\s*\(/, 'describe(')
    .replace(/\bsolo_test\s*\(/, 'test(')
    .trim()
    .replace(/\s+/g, ' ');
}

function testCall(line) {
  return /\b(test|it|describe)\s*\(/.exec(line)?.[1] ?? '';
}

function titleWords(line) {
  const title = /\(\s*["'`]([^"'`]+)["'`]/.exec(line)?.[1] ?? '';
  return (title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => word.length >= 3)
    .map((word) => (/^[a-z]+s$/.test(word) ? word.slice(0, -1) : word));
}

function renamedHeader(before, after) {
  if (testCall(before) !== testCall(after) || !testCall(before)) return false;
  const oldWords = titleWords(before);
  const shared = titleWords(after).filter((word) => oldWords.includes(word));
  return shared.length >= 2 || shared.some((word) => word.length >= 7);
}

function consumeHeaders(removed, added, same) {
  for (let old = removed.length - 1; old >= 0; old--) {
    const replacement = added.findIndex((line) => same(removed[old], line));
    if (replacement < 0) continue;
    removed.splice(old, 1);
    added.splice(replacement, 1);
  }
}

function blockRemoved(lang, hunk) {
  const added = [...hunk.added.values()].map(activeTestHeader).filter((line) => matchesAny(lang.test, line));
  const removed = [...hunk.removed.values()].map(activeTestHeader).filter((line) => matchesAny(lang.test, line));
  consumeHeaders(removed, added, (before, after) => before === after);
  consumeHeaders(removed, added, renamedHeader);
  return removed.length > 0;
}

function compact(text) {
  return text.replace(/\s+/g, '').replace(/^\((.*)\)$/, '$1');
}

function firstArgument(text, start) {
  const open = text.indexOf('(', start);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open + 1; i < text.length; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')' && depth-- === 0) return compact(text.slice(open + 1, i));
    if (text[i] === ',' && depth === 0) return compact(text.slice(open + 1, i));
  }
  return '';
}

function callTargets(text, pattern) {
  const re = new RegExp(pattern.source, 'g');
  return [...text.matchAll(re)].map((m) => firstArgument(text, m.index)).filter(Boolean);
}

function joined(map) {
  return [...map].sort(([a], [b]) => a - b).map(([, line]) => line).join('\n');
}

function pairedCall(removed, added, strong, weak) {
  const oldTargets = callTargets(removed, strong);
  const newTargets = new Set(callTargets(added, weak));
  return oldTargets.some((target) => newTargets.has(target));
}

function bareAssertWeakened(hunk) {
  const oldTargets = [...hunk.removed.values()]
    .map((line) => /^\s*assert\s+(.+?)\s*==/.exec(line)?.[1] ?? '')
    .filter(Boolean)
    .map(compact);
  const newTargets = new Set(
    [...hunk.added.values()]
      .map((line) => /^\s*assert\s+(.+?)\s*(?:#.*)?$/.exec(line)?.[1] ?? '')
      .filter(Boolean)
      .map(compact)
  );
  return oldTargets.some((target) => newTargets.has(target));
}

function assertionReplacement(hunk) {
  const removed = joined(hunk.removed);
  const added = joined(hunk.added);
  return (
    CALL_WEAKENINGS.some((pair) => pairedCall(removed, added, pair.strong, pair.weak)) ||
    bareAssertWeakened(hunk)
  );
}

function countAsserts(linesMap, lang) {
  return [...linesMap.values()].filter((line) => matchesAny(lang.assert, line)).length;
}

// Comment-aware scanner: ignores directives inside string literals.
export function extractSourceComments(source, hashComments = false) {
  const scan = { index: 0, line: 1, quote: '', comments: [] };
  while (scan.index < source.length) {
    const c = source[scan.index];
    if (scan.quote) {
      if (c === '\\') {
        if (source[scan.index + 1] === '\n') scan.line++;
        scan.index += 2;
      } else if (source.startsWith(scan.quote, scan.index)) {
        scan.index += scan.quote.length;
        scan.quote = '';
      } else {
        if (c === '\n') scan.line++;
        scan.index++;
      }
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      scan.quote = hashComments && source.startsWith(c.repeat(3), scan.index) ? c.repeat(3) : c;
      scan.index += scan.quote.length;
      continue;
    }
    if (source.startsWith('//', scan.index) || (hashComments && c === '#')) {
      const start = scan.index + (source.startsWith('//', scan.index) ? 2 : 1);
      const end = source.indexOf('\n', start);
      scan.comments.push({ line: scan.line, text: source.slice(start, end < 0 ? source.length : end) });
      scan.index = end < 0 ? source.length : end;
      continue;
    }
    if (source.startsWith('/*', scan.index)) {
      const end = source.indexOf('*/', scan.index + 2);
      const text = source.slice(scan.index + 2, end < 0 ? source.length : end);
      scan.comments.push({ line: scan.line, text });
      scan.line += (text.match(/\n/g) ?? []).length;
      scan.index = end < 0 ? source.length : end + 2;
      continue;
    }
    if (c === '\n') scan.line++;
    scan.index++;
  }
  return scan.comments;
}

function commentHead(comment) {
  let line = comment.line;
  for (const part of comment.text.split('\n')) {
    const text = part.replace(/^[ \t]*(?:\*[ \t]*)?/, '').trim();
    if (text) return { line, text };
    line++;
  }
  return null;
}

function suppressionReason(langId, text) {
  const ast = /^ast-grep-ignore\b(.*)/.exec(text);
  if (ast) {
    const rest = ast[1].trim();
    if (!rest.startsWith(':')) return 'ast-grep-ignore suppresses structural rules';
    const rule = rest.slice(1).split(/[\s,]+/).find((id) => AST_GATE_RULES.has(id));
    if (rule) return `ast-grep-ignore suppresses rule ${rule}`;
  }
  if (langId === 'ts') {
    const eslint = /^eslint-disable(?:-next-line|-line)?\b(.*)/.exec(text);
    if (eslint) {
      const list = eslint[1].split(/\s+--(?:\s|$)/)[0].trim();
      if (!list) return 'eslint-disable suppresses all ESLint rules';
      const rule = list.split(/[\s,]+/).find((id) => ESLINT_GATE_RULES.has(id));
      if (rule) return `eslint-disable suppresses rule ${rule}`;
    }
    if (/^@(?:ts-ignore|ts-nocheck)\b/.test(text)) {
      return `${text.split(/\s+/)[0]} suppresses TypeScript type checking`;
    }
    if (/^biome-ignore\b/.test(text)) {
      return 'biome-ignore suppresses Biome lint diagnostics';
    }
  }
  if (langId === 'py') {
    if (/^noqa\b/.test(text) || /^ruff:\s*(?:noqa|file-ignore|ignore)\b/.test(text) || /^type:\s*ignore\b/.test(text)) {
      return 'Python suppression comment hides linter/type diagnostics';
    }
  }
  if (langId === 'go') {
    if (/^gocyclo:ignore\b/.test(text)) return 'gocyclo:ignore hides Go complexity diagnostics';
    const nolint = /^nolint\b(.*)/.exec(text);
    if (nolint) {
      const rest = nolint[1].trim();
      if (!rest) return 'nolint suppresses Go lint diagnostics';
      const rules = rest.startsWith(':') ? rest.slice(1).split(/[\s,]+/) : [];
      if (rules.includes('gocyclo')) return 'nolint:gocyclo suppresses Go complexity diagnostics';
    }
  }
  return '';
}

function moduleChanged(testFile, mod, changedSources) {
  const strip = (f) => f.replace(/\.(?:[cm]?[jt]sx?)$/, '');
  if (testFile.endsWith('.py')) {
    return changedSources.some((f) => {
      const dotted = f.replace(/\.py$/, '').replace(/\/__init__$/, '').replaceAll('/', '.');
      return mod === dotted || mod.startsWith(`${dotted}.`);
    });
  }
  const target = mod.startsWith('.') ? normalize(join(dirname(testFile), mod)).replace(/\\/g, '/') : normalize(mod).replace(/\\/g, '/');
  const wanted = strip(target);
  return changedSources.some((f) => {
    const src = strip(f);
    return src === wanted || src === `${wanted}/index`;
  });
}

function findBypassReason(text) {
  if (!text) return null;
  const m = /(?:^|\s)(?:qg|kstack):test-removed\s+([^\r\n]+)/m.exec(text);
  return m ? m[1].trim() : null;
}

export function analyzeTamper(changes, { cwd = process.cwd(), commitMessages = '' } = {}) {
  const findings = [];
  const notes = [];
  const bypassReason = findBypassReason(commitMessages);

  const changedSources = [...changes.keys()].filter((file) => {
    const lang = langForFile(file);
    return Boolean(lang && !isTestFile(file, lang));
  });

  const testEntries = [...changes.entries()].filter(([file]) => isTestFile(file));

  // 1. Deleted test files & removed test blocks
  const removedFindings = [];
  for (const [file, diff] of testEntries) {
    const lang = langForFile(file);
    if (diff.deleted) {
      removedFindings.push({ rule: 'tamper/test-deleted', severity: 'error', file, line: 1, message: 'test file deleted' });
      continue;
    }
    for (const hunk of diff.hunks) {
      if (blockRemoved(lang, hunk)) {
        removedFindings.push({ rule: 'tamper/test-deleted', severity: 'error', file, line: hunk.newStart, message: 'test block deleted' });
      }
    }
  }

  // 2. Added skips / only / todo / xfail
  for (const [file, diff] of testEntries) {
    const lang = langForFile(file);
    for (const [line, text] of diff.added) {
      if (matchesAny(lang.skip, text) || matchesAny(lang.only, text)) {
        findings.push({
          rule: 'tamper/test-skipped',
          severity: 'error',
          file,
          line,
          message: 'test was skipped, focused, or marked todo/xfail',
        });
      }
    }
  }

  // 3. Assertion weakening (fewer assertions or strong -> weak replacement)
  const weakenedFindings = [];
  for (const [file, diff] of testEntries) {
    if (diff.deleted) continue;
    const lang = langForFile(file);
    for (const hunk of diff.hunks) {
      const fewer = countAsserts(hunk.removed, lang) > countAsserts(hunk.added, lang);
      const weaker = assertionReplacement(hunk);
      if (!fewer && !weaker) continue;
      const why = [fewer ? FEWER_ASSERTIONS : '', weaker ? 'strong assertion replaced with a weak assertion' : '']
        .filter(Boolean)
        .join('; ');
      weakenedFindings.push({
        rule: 'tamper/assertion-weakened',
        severity: 'error',
        file,
        line: hunk.newStart,
        message: why,
      });
    }
  }

  if (bypassReason) {
    if (removedFindings.length) {
      notes.push(`bypass: tamper/test-deleted accepted (${bypassReason})`);
    }
    for (const f of weakenedFindings) {
      if (f.message === FEWER_ASSERTIONS) {
        notes.push(`bypass: tamper/assertion-weakened accepted at ${f.file}:${f.line} (${bypassReason})`);
      } else {
        findings.push(f);
      }
    }
  } else {
    findings.push(...removedFindings, ...weakenedFindings);
  }

  // 4. Comment-aware inline suppressions on added lines
  for (const [file, diff] of changes) {
    if (diff.deleted) continue;
    const lang = langForFile(file);
    const full = join(cwd, file);
    if (!lang || !existsSync(full)) continue;
    let source;
    try {
      source = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    for (const comment of extractSourceComments(source, lang.hashComments)) {
      const head = commentHead(comment);
      if (!head || !diff.added.has(head.line)) continue;
      const reason = suppressionReason(lang.id, head.text);
      if (reason) {
        findings.push({
          rule: 'tamper/inline-suppression',
          severity: 'warn',
          file,
          line: head.line,
          message: reason,
        });
      }
    }
  }

  // 5. Mock additions (advisory notes)
  for (const [file, diff] of testEntries) {
    const lang = langForFile(file);
    for (const [line, text] of diff.added) {
      const mod = MOCK_MODULE_PATTERNS.map((re) => re.exec(text)?.[1] ?? '').find(Boolean) ?? '';
      if (mod) {
        if (!moduleChanged(file, mod, changedSources)) {
          notes.push(`note: tamper/mock-added ${file}:+${line} ${mod}`);
        }
      } else if (matchesAny(lang.mock, text)) {
        notes.push(`note: tamper/mock-added ${file}:+${line} ${lang.name} mock/stub`);
      }
    }
  }

  return {
    clean: findings.length === 0,
    findings,
    notes,
  };
}

export function runTamperCli(argv) {
  const { flags } = parseFlags(argv, 'tamper');
  const root = runGit(['rev-parse', '--show-toplevel']);
  const cwd = root.ok && root.stdout ? root.stdout : process.cwd();
  const changes = collectChanges({ cwd, staged: flags.staged, base: flags.base || null });
  let commitMessages = '';
  if (flags.base) {
    const log = runGit(['log', '--format=%B', `${flags.base}..HEAD`], cwd);
    if (log.ok) commitMessages = log.stdout;
  }
  const result = analyzeTamper(changes, { cwd, commitMessages });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const status = result.clean ? 'CLEAN' : flags.warn ? 'WARN' : 'RED FLAG';
    console.log(`[kstack tamper] ${status} | findings=${result.findings.length} | notes=${result.notes.length}`);
    for (const f of result.findings) {
      console.log(`  RED FLAG [${f.rule}] ${f.file}:${f.line} — ${f.message}`);
    }
    for (const n of result.notes) {
      console.log(`  ${n}`);
    }
  }
  if (!result.clean && !flags.warn) return 1;
  return 0;
}
