import { parseFlags, runGit } from './cli-utils.mjs';

const CODE_EXT_RE = /\.(js|mjs|cjs|ts|tsx|jsx|py|go|rs|rb|java|kt|c|cpp|h|hpp|cs|php|sh|swift)$/i;
const TEST_FILE_RE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$/i;
const CLI_FILE_RE = /(^|\/)(bin|cli)\//i;

const RULES = [
  {
    id: 'conflict-marker',
    severity: 'error',
    test: (line) => /^(<{7}|={7}|>{7})/.test(line),
    message: 'Unresolved merge conflict marker',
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

export function analyzeDiffText(diffText, options = {}) {
  const findings = [];
  const addedCountByFile = new Map();
  let currentFile = null;
  let currentLine = 0;
  const maxAddedPerFile = Number(options.maxAddedPerFile || 250);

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
  }

  return {
    clean: findings.length === 0,
    filesChecked: addedCountByFile.size,
    findings,
  };
}

export function runDeslopCli(argv) {
  const { flags } = parseFlags(argv);
  const cwd = process.cwd();

  const gitArgs = ['diff', '--unified=0', '--no-color'];
  if (flags.staged) {
    gitArgs.push('--cached');
  } else if (flags.base) {
    gitArgs.push(String(flags.base));
  }

  const diffRes = runGit(gitArgs, cwd);
  if (!diffRes.ok) {
    console.error(`Error running git diff: ${diffRes.stderr}`);
    return 2;
  }

  const result = analyzeDiffText(diffRes.stdout, {
    maxAddedPerFile: flags['max-added'] || 250,
    allowConsole: Boolean(flags['allow-console']),
    includeTests: Boolean(flags['include-tests']),
  });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return result.clean || flags.warn ? 0 : 1;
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
