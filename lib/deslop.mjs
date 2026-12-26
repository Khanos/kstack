import { printChecks, requiredTool, runChecks } from './adapters.mjs';
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { parseFlags, runGit } from './cli-utils.mjs';

const CODE_EXT_RE = /\.(js|mjs|cjs|ts|tsx|jsx|py|go|rs|rb|java|kt|c|cpp|h|hpp|cs|php|sh|swift)$/i;
const JS_TS_EXT_RE = /\.(js|mjs|cjs|ts|tsx|jsx)$/i;
const TS_EXT_RE = /\.(ts|tsx)$/i;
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

function planFix(plans, file, line, original, isTestFile, options) {
  const remove = JS_TS_EXT_RE.test(file) && (!isTestFile || options.includeTests)
    && /^\s*debugger\s*;?\s*$/.test(original);
  if (remove || /[ \t]+$/.test(original)) {
    plans.push({ file, line, original, action: remove ? 'remove-debugger' : 'trim-whitespace' });
  }
}

function editFile(full, edits, dryRun) {
  const stat = lstatSync(full, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1 || realpathSync(full) !== full) return [];
  const bytes = readFileSync(full);
  const text = bytes.toString('utf8');
  if (!Buffer.from(text).equals(bytes)) return [];
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const lines = text.slice(bom.length).split(/(?<=\n)/);
  const accepted = [];
  for (const edit of edits) {
    const index = edit.line - 1;
    const source = lines[index];
    if (source == null) continue;
    const eol = source.match(/\r?\n$/)?.[0] ?? '';
    const body = source.slice(0, source.length - eol.length);
    const expected = index === 0 ? bom + body : body;
    if (expected !== edit.original) continue;
    lines[index] = edit.action === 'remove-debugger' ? '' : body.replace(/[ \t]+$/, '') + eol;
    accepted.push(edit);
  }

  if (accepted.length && !dryRun) {
    let output = lines.join('');
    if (!text.endsWith('\n')) output = output.replace(/\r?\n$/, '');
    if (!readFileSync(full).equals(bytes)) return [];
    writeFileSync(full, bom + output, 'utf8');
  }
  return accepted;
}

export function applySafeFixes(plans, cwd = process.cwd(), dryRun = false) {
  const groups = new Map();
  for (const plan of plans) {
    if (!groups.has(plan.file)) groups.set(plan.file, []);
    groups.get(plan.file).push(plan);
  }
  const fixed = [];
  const details = [];
  const fixes = { proposed: plans.length, applied: 0, skipped: 0, conflicts: 0 };
  const root = realpathSync(cwd);
  for (const [file, edits] of groups) {
    const full = resolve(root, file);
    const local = relative(root, full);
    const accepted = new Set(!isAbsolute(local) && !local.split(/[\\/]/).includes('..')
      ? editFile(full, edits, dryRun) : []);
    if (!dryRun && accepted.size) {
      fixed.push({ file, changes: accepted.size });
      fixes.applied += accepted.size;
    }
    for (const edit of edits) {
      const status = !accepted.has(edit) ? 'conflict' : dryRun ? 'proposed' : 'applied';
      if (status === 'conflict') {
        fixes.skipped++;
        fixes.conflicts++;
      }
      details.push({ file, line: edit.line, action: edit.action, status });
    }
  }
  return { fixed, fixes, details };
}

export function analyzeDiffText(diffText, options = {}) {
  const findings = [];
  const addedCountByFile = new Map();
  const commentCountByFile = new Map();
  const fileContentsCache = new Map();
  let currentFile = null;
  let inHunk = false;
  let currentLine = 0;
  const maxAddedPerFile = Number(options.maxAddedPerFile || 250);
  const cwd = options.cwd || null;

  for (const rawLine of diffText.split('\n')) {
    if (rawLine.startsWith('diff --git ')) {
      currentFile = null;
      inHunk = false;
      continue;
    }
    if (!inHunk && rawLine.startsWith('+++ ')) {
      let path = rawLine.slice(4).replace(/\t$/, '');
      if (path.startsWith('"')) {
        try {
          path = JSON.parse(path);
        } catch {
          path = '';
        }
      }
      currentFile = path.startsWith('b/') ? path.slice(2) : null;
      continue;
    }
    if (rawLine.startsWith('@@ ')) {
      const m = rawLine.match(/\+(\d+)/);
      inHunk = Boolean(m);
      if (m) currentLine = Number(m[1]) - 1;
      continue;
    }
    if (!inHunk || !currentFile || !CODE_EXT_RE.test(currentFile)) {
      continue;
    }
    if (rawLine.startsWith('+')) {
      currentLine += 1;
      const content = rawLine.slice(1).replace(/\r$/, '');
      addedCountByFile.set(currentFile, (addedCountByFile.get(currentFile) || 0) + 1);
      if (COMMENT_LINE_RE.test(content)) {
        commentCountByFile.set(currentFile, (commentCountByFile.get(currentFile) || 0) + 1);
      }

      const isTestFile = TEST_FILE_RE.test(currentFile);
      if (options.plans) planFix(options.plans, currentFile, currentLine, content, isTestFile, options);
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
          const indexed = options.staged && runGit(['show', ':' + currentFile], cwd, { raw: true });
          fileContentsCache.set(currentFile, options.staged ? (indexed.ok ? indexed.stdout : null)
            : existsSync(full) ? readFileSync(full, 'utf8') : null);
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
    } else if (rawLine.startsWith(' ')) {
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
  const { checks, findings: external } = runChecks(cwd, {
    files: changedFiles, lint: options.withLinter, tier2: options.withTier2, pin: options.pin, secrets: options.secrets, hasPatch: Boolean(diffText),
  });
  findings.push(...external);
  if (options.secrets) {
    for (const finding of findings) {
      delete finding.snippet;
      if (finding.rule === 'unused-import') finding.message = 'Unused added import';
    }
  }
  return {
    checks,
    clean: findings.length === 0 && !checks.some((c) => c.status === 'error'),
    filesChecked: addedCountByFile.size,
    changedFiles,
    findings,
  };
}

export function runDeslopCli(argv) {
  const { flags } = parseFlags(argv, 'deslop');
  if (flags.staged && flags.fix) {
    console.error('Cannot combine --staged with --fix. Run kstack deslop --fix before staging changes.');
    return 2;
  }
  const dryRun = flags['dry-run'];
  if (dryRun && !flags.fix) {
    console.error('--dry-run requires --fix');
    return 2;
  }
  const pin = requiredTool(flags['require-tool']);
  const secrets = flags['secret-scan'] || pin?.tool === 'gitleaks';
  const lint = flags['with-linter'] || flags['with-tier2'] || (pin && pin.tool !== 'gitleaks');
  const disabled = (key) => argv.some((arg) => arg.startsWith('--' + key + '=')) && !flags[key];
  if (pin && (dryRun || disabled(pin.tool === 'gitleaks' ? 'secret-scan' : 'with-linter'))) {
    console.error('Required checks cannot be disabled or used in preview mode.');
    return 2;
  }
  if (flags.staged && lint) {
    console.error('--staged cannot use working tree linters.');
    return 2;
  }
  if (secrets && (!flags.staged || flags.base)) {
    console.error('Secret scanning requires --staged without --base.');
    return 2;
  }
  const root = runGit(['rev-parse', '--show-toplevel'], process.cwd(), { raw: true });
  if (!root.ok) {
    console.error(root.stderr);
    return 2;
  }
  const cwd = root.stdout.replace(/\n$/, '');
  const gitArgs = ['-c', 'core.quotePath=false', 'diff', '--unified=0', '--no-color', '--no-ext-diff',
    '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/'];
  if (flags.staged) gitArgs.push('--cached');
  if (flags.base && !flags.staged) gitArgs.push('--end-of-options', flags.base);
  gitArgs.push('--');

  const options = {
    cwd,
    staged: flags.staged,
    maxAddedPerFile: flags['max-added'] || 250,
    allowConsole: flags['allow-console'],
    includeTests: flags['include-tests'],
  };
  const plans = [];
  let diff = runGit(gitArgs, cwd, { raw: true });
  if (!diff.ok) {
    console.error(`Error running git diff: ${diff.stderr}`);
    return 2;
  }
  const analysis = { ...options, withLinter: flags['with-linter'] && !dryRun, withTier2: flags['with-tier2'] && !dryRun, pin, secrets };
  let result = analyzeDiffText(diff.stdout, flags.fix ? { ...options, plans } : analysis);
  // Check a required linter before modifying files, then lint the resulting diff.
  const preflight = flags.fix && pin && plans.length ? runChecks(cwd, { pin }).checks : [];
  const blocked = preflight.some((c) => c.status === 'error');
  if (blocked) {
    result.checks = preflight;
    result.clean = false;
  }
  const report = applySafeFixes(blocked ? [] : plans, cwd, dryRun);
  if (report.fixes.applied || report.fixes.conflicts) {
    diff = runGit(gitArgs, cwd, { raw: true });
    if (!diff.ok) {
      console.error(`Error rechecking git diff: ${diff.stderr}`);
      return 2;
    }
  }
  if (flags.fix && !blocked && (report.fixes.applied || report.fixes.conflicts || analysis.withLinter || analysis.withTier2 || pin)) {
    result = analyzeDiffText(diff.stdout, analysis);
  }
  if (report.fixes.conflicts) result.clean = false;
  const failed = result.checks.some((c) => c.status === 'error');
  const passed = result.clean || (flags.warn && !report.fixes.conflicts);
  const exitCode = failed ? 2 : passed ? 0 : 1;
  if (flags.json) {
    console.log(JSON.stringify({ ...result, ...report }, null, 2));
    return exitCode;
  }
  if (flags.fix) {
    const { proposed, applied, skipped, conflicts } = report.fixes;
    console.log(`[kstack deslop] ${proposed} proposed, ${applied} applied, ${skipped} skipped, ${conflicts} conflicts`);
    for (const { file, line, action, status } of report.details) {
      console.log(`  ${file}:${line} [${status}] ${action}`);
    }
    if (dryRun) console.log('Dry run. No files modified.');
  }

  printChecks(result.checks);
  if (failed) console.error('[kstack deslop] External check failed.');
  if (result.clean) {
    const scope = result.checks.length ? 'Completed checks only. ' : '';
    console.log(`[kstack deslop] ${scope}CLEAN (${result.filesChecked} code file(s) checked).`);
    return 0;
  }

  console.log(`[kstack deslop] Found ${result.findings.length} issue(s) across ${result.filesChecked} file(s):`);
  for (const f of result.findings) {
    console.log(`  ${f.file}:${f.line} [${f.rule}] ${f.message}`);
    if (f.snippet) console.log(`    > ${f.snippet}`);
  }
  return exitCode;
}
