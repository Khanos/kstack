import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { estimateTokens, getGitContext, parseFlags, runGit } from './cli-utils.mjs';

const IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
  '.kstack',
  '.audit',
  'target',
  '.turbo',
]);

const SYMBOL_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs']);

function extractSymbols(filePath) {
  try {
    const content = readFileSync(filePath, 'utf8');
    const symbols = [];
    for (const line of content.split('\n')) {
      const m =
        line.match(/^export\s+(?:async\s+)?(?:function|class|const|type|interface)\s+([A-Za-z0-9_]+)/) ||
        line.match(/^(?:def|class)\s+([A-Za-z0-9_]+)/) ||
        line.match(/^func\s+(?:\([^)]+\)\s+)?([A-Z][A-Za-z0-9_]*)/) ||
        line.match(/^pub\s+(?:async\s+)?(?:fn|struct|enum|trait)\s+([A-Za-z0-9_]+)/);
      if (m) symbols.push(m[1]);
      if (symbols.length >= 8) break;
    }
    return symbols;
  } catch {
    return [];
  }
}

function walkFiles(rootDir, maxFiles, maxDepth = 4) {
  const files = [];

  function walk(dir, depth) {
    if (depth > maxDepth || files.length >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      if (IGNORE_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        files.push(full);
      }
    }
  }

  walk(rootDir, 0);
  return files;
}

function detectStack(cwd) {
  const stack = [];
  const scripts = {};
  const pkgPath = join(cwd, 'package.json');
  if (existsSync(pkgPath)) {
    stack.push('node');
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      if (pkg.scripts) Object.assign(scripts, pkg.scripts);
    } catch {
      // ignore invalid json
    }
  }
  if (existsSync(join(cwd, 'tsconfig.json'))) stack.push('typescript');
  if (existsSync(join(cwd, 'pyproject.toml')) || existsSync(join(cwd, 'requirements.txt'))) stack.push('python');
  if (existsSync(join(cwd, 'go.mod'))) stack.push('go');
  if (existsSync(join(cwd, 'Cargo.toml'))) stack.push('rust');
  if (existsSync(join(cwd, 'Makefile'))) stack.push('make');
  return { stack, scripts };
}

export function buildRepoMap(cwd = process.cwd(), options = {}) {
  const maxFiles = Number(options.maxFiles || 50);
  const includeSymbols = Boolean(options.symbols);
  const git = getGitContext(cwd);
  const recentLog = git.isRepo ? runGit(['log', '-n', '5', '--oneline'], cwd) : { ok: false, stdout: '' };
  const { stack, scripts } = detectStack(cwd);
  const files = walkFiles(cwd, maxFiles).map((full) => {
    const rel = relative(cwd, full);
    const entry = { path: rel };
    if (includeSymbols && SYMBOL_EXTS.has(extname(full))) {
      const syms = extractSymbols(full);
      if (syms.length > 0) entry.symbols = syms;
    }
    return entry;
  });

  return {
    root: cwd,
    git: {
      ...git,
      recentCommits: recentLog.ok && recentLog.stdout ? recentLog.stdout.split('\n') : [],
    },
    stack,
    scripts,
    fileCount: files.length,
    files,
  };
}

export function formatRepoMap(map) {
  const lines = [
    `repo-map | branch=${map.git.branch} | head=${map.git.commit} | dirty=${map.git.dirtyCount}`,
    `stack: ${map.stack.length > 0 ? map.stack.join(', ') : 'unknown'}`,
  ];

  const scriptEntries = Object.entries(map.scripts);
  if (scriptEntries.length > 0) {
    lines.push('scripts:');
    for (const [k, v] of scriptEntries.slice(0, 10)) {
      lines.push(`  ${k}: ${v}`);
    }
  }

  if (map.git.recentCommits.length > 0) {
    lines.push('recent commits:');
    for (const c of map.git.recentCommits) {
      lines.push(`  ${c}`);
    }
  }

  lines.push(`files (showing ${map.files.length}):`);
  for (const f of map.files) {
    const syms = f.symbols ? ` -> [${f.symbols.join(', ')}]` : '';
    lines.push(`  ${f.path}${syms}`);
  }

  return lines.join('\n');
}

export function runRepoMapCli(argv) {
  const { flags } = parseFlags(argv, 'repo-map');
  const dir = flags.dir ? String(flags.dir) : process.cwd();
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    console.error(`Directory not found: ${dir}`);
    return 2;
  }

  const map = buildRepoMap(dir, {
    maxFiles: flags['max-files'] || 50,
    symbols: Boolean(flags.symbols),
  });

  if (flags.json) {
    console.log(JSON.stringify(map, null, 2));
    return 0;
  }

  const out = formatRepoMap(map);
  console.log(out);
  console.log(`--- (~${estimateTokens(out)} tokens)`);
  return 0;
}
