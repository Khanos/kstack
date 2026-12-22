import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFlags, runGit } from './cli-utils.mjs';

const CODE_EXT_RE = /\.(js|mjs|cjs|ts|tsx|jsx|py|go|rs|rb|java|kt|c|cpp|h|hpp|cs|php|sh|swift)$/i;
const JS_TS_EXT_RE = /\.(js|mjs|cjs|ts|tsx|jsx)$/i;
const TS_EXT_RE = /\.(ts|tsx)$/i;
const PY_EXT_RE = /\.py$/i;
const TEST_FILE_RE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$/i;
const CLI_FILE_RE = /(^|\/)(bin|cli)\//i;
const COMMENT_LINE_RE = /^\s*(\/\/|#|\/\*|\*)/;

const RULES = [
  {
    id: 'conflict-marker',
    severity: 'error',
    test: (line) => /^(<{7}|={7}|>{7})/.test(line),
    message: 'Unresolved merge conflict marker',
  },
  {
    id: 'type-evasion',
    severity: 'warn',
    skipTests: true,
    test: (line, file) =>
      TS_EXT_RE.test(file) && /(\bas\s+any\b|:\s*any\b|@ts-ignore\b|@ts-nocheck\b)/.test(line),
    message: 'TypeScript safety evasion (any / @ts-ignore / @ts-nocheck)',
  },
  {
    id: 'lint-suppression',
    severity: 'warn',
    skipTests: true,
    test: (line) =>
      /(\/\/|\/\*|#)\s*(eslint-disable|biome-ignore|noqa\b|type:\s*ignore\b)/i.test(line),
    message: 'Linter or type-checker suppression comment',
  },
  {
    id: 'empty-catch',
    severity: 'warn',
    skipTests: true,
    test: (line) => /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(line),
    message: 'Empty catch block silently swallows errors',
  },
  {
    id: 'debug-log',
    severity: 'warn',
    skipTests: true,
    test: (line, file, options) => {
      if (/^\s*debugger\s*;?\s*$/.test(line)) return true;
      if (/\b(console\.(debug|trace)\s*\(|pdb\.set_trace\s*\(|breakpoint\s*\()/.test(line)) return true;
      if (!options.allowConsole && !CLI_FILE_RE.test(file) && /\bconsole\.log\s*\(/.test(line)) {
        return true;
      }
      return false;
    },
    message: 'Leftover debug log or debugger statement',
  },
  {
    id: 'commented-out-code',
    severity: 'warn',
    skipTests: true,
    test: (line) =>
      /^\s*(\/\/|#)\s*(const|let|var|function|return|import|export|if\s*\(|for\s*\(|while\s*\(|class\s+|def\s+|await\s+)\b/.test(
        line
      ),
    message: 'Commented-out code block (delete instead of commenting out)',
  },
  {
    id: 'unresolved-marker',
    severity: 'warn',
    skipTests: true,
    test: (line) => /(\/\/|#|\*)\s*(TODO|FIXME|HACK|XXX|TEMP)\b/.test(line),
    message: 'Unresolved TODO/FIXME/HACK marker in comment',
  },
  {
    id: 'narrating-comment',
    severity: 'warn',
    skipTests: true,
    test: (line) =>
      /^\s*(\/\/|#)\s*(increment|decrement|return\s+(the\s+)?result|set\s+\w+\s+to|loop\s+through|iterate\s+over|check\s+if|import\s+dependencies|define\s+(the\s+)?function)\b/i.test(
        line
      ),
    message: 'Narrating comment that restates the code',
  },
  {
    id: 'trailing-whitespace',
    severity: 'info',
    test: (line) => /[ \t]+$/.test(line),
    message: 'Trailing whitespace',
  },
];

export function findUnusedImportsInLine(line, fileContent) {
  const m = line.match(/^\s*import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"][^'"]+['"]/);
  if (!m) return [];
  const bindings = m[1]
    .split(',')
    .map((part) => part.trim().replace(/^type\s+/, ''))
    .filter(Boolean)
    .map((part) => {
      const asMatch = part.match(/\bas\s+([A-Za-z0-9_$]+)$/);
      return asMatch ? asMatch[1] : part;
    });

  const unused = [];
  for (const name of bindings) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = fileContent.match(new RegExp(`\\b${escaped}\\b`, 'g')) || [];
    if (matches.length <= 1) {
      unused.push(name);
    }
  }
  return unused;
}

export function applySafeFixes(files, cwd = process.cwd()) {
  const fixed = [];
  for (const rel of files) {
    const full = join(cwd, rel);
    if (!existsSync(full)) continue;
    const orig = readFileSync(full, 'utf8');
    let changes = 0;
    const nextLines = [];
    for (const line of orig.split('\n')) {
      if (/^\s*debugger\s*;?\s*$/.test(line)) {
        changes += 1;
        continue;
      }
      const trimmed = line.replace(/[ \t]+$/, '');
      if (trimmed !== line) changes += 1;
      nextLines.push(trimmed);
    }
    if (changes > 0) {
      writeFileSync(full, nextLines.join('\n'), 'utf8');
      fixed.push({ file: rel, changes });
    }
  }
  return fixed;
}

export function runProjectLinter(files, cwd = process.cwd()) {
  const findings = [];
  const jsFiles = files.filter((f) => JS_TS_EXT_RE.test(f) && existsSync(join(cwd, f)));
  const pyFiles = files.filter((f) => PY_EXT_RE.test(f) && existsSync(join(cwd, f)));

  const biomeBin = join(cwd, 'node_modules', '.bin', 'biome');
  const eslintBin = join(cwd, 'node_modules', '.bin', 'eslint');

  if (jsFiles.length > 0 && existsSync(biomeBin)) {
    const res = spawnSync(biomeBin, ['lint', ...jsFiles], { cwd, encoding: 'utf8' });
    if (res.status !== 0) {
      findings.push({
        file: jsFiles[0],
        line: 1,
        rule: 'project-linter',
        severity: 'error',
        message: 'biome lint reported issues',
        snippet: (res.stdout || res.stderr || '').trim().split('\n').slice(0, 3).join(' | ').slice(0, 120),
      });
    }
  } else if (jsFiles.length > 0 && existsSync(eslintBin)) {
    const res = spawnSync(eslintBin, ['--format', 'compact', ...jsFiles], { cwd, encoding: 'utf8' });
    if (res.status !== 0) {
      for (const line of (res.stdout || '').split('\n').filter((l) => /: line \d+/.test(l)).slice(0, 10)) {
        findings.push({
          file: jsFiles[0],
          line: 1,
          rule: 'project-linter',
          severity: 'error',
          message: 'eslint reported issue',
          snippet: line.trim().slice(0, 120),
        });
      }
    }
  }

  if (pyFiles.length > 0) {
    const ruffCheck = spawnSync('ruff', ['check', '--output-format=concise', ...pyFiles], { cwd, encoding: 'utf8' });
    if (!ruffCheck.error && ruffCheck.status !== 0) {
      for (const line of (ruffCheck.stdout || '').split('\n').filter(Boolean).slice(0, 10)) {
        findings.push({
          file: pyFiles[0],
          line: 1,
          rule: 'project-linter',
          severity: 'error',
          message: 'ruff reported issue',
          snippet: line.trim().slice(0, 120),
        });
      }
    }
  }

  return findings;
}

export function analyzeDiffText(diffText, options = {}) {
  const findings = [];
  const addedCountByFile = new Map();
  const commentCountByFile = new Map();
  const fileContentsCache = new Map();
  let currentFile = null;
  let currentLine = 0;
  const maxAddedPerFile = Number(options.maxAddedPerFile || 250);
  const cwd = options.cwd || null;

  for (const rawLine of diffText.split('\n')) {
    if (rawLine.startsWith('+++ b/')) {
      currentFile = rawLine.slice(6).trim();
      continue;
    }
    if (rawLine.startsWith('@@ ')) {
      const m = rawLine.match(/\+(\d+)/);
      if (m) currentLine = Number(m[1]) - 1;
      continue;
    }
    if (!currentFile || !CODE_EXT_RE.test(currentFile)) {
      continue;
    }
    if (rawLine.startsWith('+') && !rawLine.startsWith('+++')) {
      currentLine += 1;
      const content = rawLine.slice(1);
      addedCountByFile.set(currentFile, (addedCountByFile.get(currentFile) || 0) + 1);
      if (COMMENT_LINE_RE.test(content)) {
        commentCountByFile.set(currentFile, (commentCountByFile.get(currentFile) || 0) + 1);
      }

      const isTestFile = TEST_FILE_RE.test(currentFile);
      for (const rule of RULES) {
        if (rule.skipTests && isTestFile && !options.includeTests) continue;
        if (rule.test(content, currentFile, options)) {
          findings.push({
            file: currentFile,
            line: currentLine,
            rule: rule.id,
            severity: rule.severity,
            message: rule.message,
            snippet: content.trim().slice(0, 100),
          });
        }
      }

      if (cwd && JS_TS_EXT_RE.test(currentFile) && (!isTestFile || options.includeTests)) {
        if (!fileContentsCache.has(currentFile)) {
          const full = join(cwd, currentFile);
          fileContentsCache.set(currentFile, existsSync(full) ? readFileSync(full, 'utf8') : null);
        }
        const fileText = fileContentsCache.get(currentFile);
        if (fileText) {
          const unused = findUnusedImportsInLine(content, fileText);
          if (unused.length > 0) {
            findings.push({
              file: currentFile,
              line: currentLine,
              rule: 'unused-import',
              severity: 'warn',
              message: `Unused added import(s): ${unused.join(', ')}`,
              snippet: content.trim().slice(0, 100),
            });
          }
        }
      }
    } else if (!rawLine.startsWith('-')) {
      currentLine += 1;
    }
  }

  for (const [file, count] of addedCountByFile.entries()) {
    if (count > maxAddedPerFile) {
      findings.push({
        file,
        line: 1,
        rule: 'large-diff-file',
        severity: 'info',
        message: `Added ${count} lines (>${maxAddedPerFile}); check Laziness Protocol for unnecessary bloat`,
        snippet: `+${count} lines`,
      });
    }
    const comments = commentCountByFile.get(file) || 0;
    if (count >= 20 && comments / count > 0.25 && !TEST_FILE_RE.test(file)) {
      const pct = Math.round((comments / count) * 100);
      findings.push({
        file,
        line: 1,
        rule: 'high-comment-ratio',
        severity: 'warn',
        message: `${pct}% of added lines are comments (${comments}/${count}); check for LLM over-narration`,
        snippet: `${comments}/${count} comment lines`,
      });
    }
  }

  const changedFiles = [...addedCountByFile.keys()];
  if (options.withLinter && cwd && changedFiles.length > 0) {
    findings.push(...runProjectLinter(changedFiles, cwd));
  }

  return {
    clean: findings.length === 0,
    filesChecked: addedCountByFile.size,
    changedFiles,
    findings,
  };
}

export function runDeslopCli(argv) {
  const { flags } = parseFlags(argv, 'deslop');
  const cwd = process.cwd();

  const gitArgs = ['diff', '--unified=0', '--no-color'];
  if (flags.staged) {
    gitArgs.push('--cached');
  } else if (flags.base) {
    gitArgs.push(String(flags.base));
  }

  let diffRes = runGit(gitArgs, cwd);
  if (!diffRes.ok) {
    console.error(`Error running git diff: ${diffRes.stderr}`);
    return 2;
  }

  let fixed = [];
  if (flags.fix) {
    const pre = analyzeDiffText(diffRes.stdout, { cwd });
    const fixableFiles = [
      ...new Set(
        pre.findings
          .filter((f) => f.rule === 'trailing-whitespace' || f.rule === 'debug-log')
          .map((f) => f.file)
      ),
    ];
    if (fixableFiles.length > 0) {
      fixed = applySafeFixes(fixableFiles, cwd);
      diffRes = runGit(gitArgs, cwd);
    }
  }

  const result = analyzeDiffText(diffRes.stdout, {
    cwd,
    maxAddedPerFile: flags['max-added'] || 250,
    allowConsole: Boolean(flags['allow-console']),
    includeTests: Boolean(flags['include-tests']),
    withLinter: Boolean(flags['with-linter']),
  });

  if (flags.json) {
    console.log(JSON.stringify({ ...result, fixed }, null, 2));
    return result.clean || flags.warn ? 0 : 1;
  }

  if (fixed.length > 0) {
    console.log(`[kstack deslop] Auto-fixed ${fixed.length} file(s) (trailing whitespace / debugger).`);
  }

  if (result.clean) {
    console.log(`[kstack deslop] CLEAN (${result.filesChecked} code file(s) checked).`);
    return 0;
  }

  console.log(`[kstack deslop] Found ${result.findings.length} issue(s) across ${result.filesChecked} file(s):`);
  for (const f of result.findings) {
    console.log(`  ${f.file}:${f.line} [${f.rule}] ${f.message}`);
    console.log(`    > ${f.snippet}`);
  }
  return flags.warn ? 0 : 1;
}
