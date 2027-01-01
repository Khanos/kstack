import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { analyzeBlastRadius } from './blast-radius.mjs';
import { estimateTokens, parseFlags, runGit } from './cli-utils.mjs';
import { replaceJson, withLock } from './persistence.mjs';

const IGNORE_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', '.next', '.nuxt', '.venv', 'venv',
  '__pycache__', 'coverage', '.kstack', '.audit', 'target', '.turbo',
]);
const SYMBOL_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs']);
const ENTRYPOINT_RE = /^(?:package\.json|pyproject\.toml|go\.mod|Cargo\.toml|bin\/[^/]+|src\/index\.[^/]+)$/i;
const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'are', 'was', 'were',
  'fix', 'add', 'use', 'run', 'how', 'why', 'what', 'when', 'where', 'file', 'files',
]);
const CACHE_VERSION = 1;

function tokenizeQuery(query) {
  return [...new Set(
    String(query || '')
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok))
  )];
}

function listAllFiles(cwd, maxFiles = 1000) {
  const out = [];
  const unreadable = [];
  let truncated = false;
  function walk(dir) {
    if (truncated) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      unreadable.push(relative(cwd, dir).replace(/\\/g, '/') || '.');
      return;
    }
    for (const entry of entries) {
      if (out.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (IGNORE_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(relative(cwd, full).replace(/\\/g, '/'));
    }
  }
  walk(cwd);
  return { files: out, truncated, unreadable };
}

function extractSymbols(absPath) {
  const content = readFileSync(absPath, 'utf8');
  const symbols = [];
  for (const line of content.split('\n')) {
    const m =
      line.match(/^export\s+(?:async\s+)?(?:function|class|const|type|interface)\s+([A-Za-z0-9_]+)/) ||
      line.match(/^(?:def|class)\s+([A-Za-z0-9_]+)/) ||
      line.match(/^func\s+(?:\([^)]+\)\s+)?([A-Z][A-Za-z0-9_]*)/) ||
      line.match(/^pub\s+(?:async\s+)?(?:fn|struct|enum|trait)\s+([A-Za-z0-9_]+)/);
    if (m) symbols.push(m[1]);
    if (symbols.length >= 12) break;
  }
  return symbols;
}

function loadCache(cachePath) {
  if (!existsSync(cachePath)) return { version: CACHE_VERSION, entries: {} };
  try {
    const parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
    if (parsed?.version !== CACHE_VERSION || !parsed.entries) {
      return { version: CACHE_VERSION, entries: {} };
    }
    return parsed;
  } catch {
    return { version: CACHE_VERSION, entries: {} };
  }
}

function getDiffFiles(cwd, base = null) {
  const diffArgs = ['diff', '--name-only', '-z'];
  if (base) diffArgs.push('--end-of-options', base);
  diffArgs.push('--');
  const res = runGit(diffArgs, cwd, { raw: true });
  const untracked = runGit(['ls-files', '--others', '--exclude-standard', '-z'], cwd, { raw: true });
  const files = new Set();
  if (res.ok && res.stdout) for (const f of res.stdout.split('\0').filter(Boolean)) files.add(f.replace(/\\/g, '/'));
  if (untracked.ok && untracked.stdout) {
    for (const f of untracked.stdout.split('\0').filter(Boolean)) {
      if (!f.startsWith('.kstack/')) files.add(f.replace(/\\/g, '/'));
    }
  }
  return [...files];
}

export function selectRelevantContext({
  cwd = process.cwd(),
  base = null,
  files = [],
  query = '',
  maxTokens = 800,
  includeSymbols = true,
  readOnly = false,
} = {}) {
  const rootRes = runGit(['rev-parse', '--show-toplevel'], cwd, { raw: true });
  const repoRoot = rootRes.ok && rootRes.stdout.trim() ? rootRes.stdout.replace(/\n$/, '') : cwd;
  const isReadOnly = Boolean(readOnly) || process.env.KSTACK_READ_ONLY === '1';
  const kstackDir = join(repoRoot, '.kstack');
  const canUseCache = !isReadOnly && existsSync(kstackDir);
  const cachePath = join(kstackDir, 'cache', 'symbols.json');
  const cache = canUseCache ? loadCache(cachePath) : { version: CACHE_VERSION, entries: {} };
  let cacheDirty = false;
  let cacheHits = 0;

  const warnings = [];
  const { files: allFiles, truncated, unreadable } = listAllFiles(repoRoot);
  const known = new Set(allFiles);

  const explicitFiles = [...new Set(files.map((f) => f.trim().replace(/\\/g, '/')).filter(Boolean))];
  for (const f of explicitFiles) {
    if (!known.has(f) && !existsSync(join(repoRoot, f))) {
      warnings.push(`Missing file: ${f}`);
    }
  }

  const diffFiles = explicitFiles.length > 0 ? explicitFiles : getDiffFiles(repoRoot, base);
  const seedFiles = diffFiles.filter((f) => known.has(f));
  const seedSet = new Set(seedFiles);

  const blastSet = new Set();
  if (seedFiles.length > 0) {
    const br = analyzeBlastRadius(seedFiles, repoRoot);
    for (const deps of Object.values(br.byTarget)) {
      for (const d of deps) blastSet.add(d);
    }
    for (const t of br.impactedTests) blastSet.add(t);
  }

  const tokens = tokenizeQuery(query);
  const scored = [];

  for (const rel of allFiles) {
    let symbols = [];
    if (includeSymbols && SYMBOL_EXTS.has(extname(rel))) {
      const full = join(repoRoot, rel);
      try {
        const st = statSync(full);
        const cached = cache.entries[rel];
        if (cached && cached.mtimeMs === st.mtimeMs && cached.ctimeMs === st.ctimeMs && cached.size === st.size) {
          symbols = cached.symbols;
          cacheHits += 1;
        } else {
          symbols = extractSymbols(full);
          if (canUseCache) {
            cache.entries[rel] = { mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, size: st.size, symbols };
            cacheDirty = true;
          }
        }
      } catch {
        symbols = [];
      }
    }

    let score = 0;
    const reasons = [];
    if (seedSet.has(rel)) {
      score += 100;
      reasons.push(explicitFiles.length > 0 ? 'explicit' : 'diff');
    }
    if (blastSet.has(rel)) {
      score += 60;
      reasons.push('impact');
    }
    if (tokens.length > 0) {
      const pathLower = rel.toLowerCase();
      const symLower = symbols.join(' ').toLowerCase();
      let matches = 0;
      for (const tok of tokens) {
        if (pathLower.includes(tok) || symLower.includes(tok)) matches += 1;
      }
      if (matches > 0) {
        score += matches * 30;
        reasons.push(`query:${matches}`);
      }
    }
    if (ENTRYPOINT_RE.test(rel)) {
      score += 10;
      reasons.push('entry');
    }

    scored.push({ path: rel, score, reasons, ...(symbols.length > 0 ? { symbols } : {}) });
  }

  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const selected = [];
  let usedTokens = 0;
  for (const entry of scored) {
    const line = entry.symbols?.length ? `${entry.path} -> [${entry.symbols.join(', ')}]` : entry.path;
    const cost = estimateTokens(line + '\n');
    if (selected.length > 0 && usedTokens + cost > maxTokens) continue;
    selected.push(entry);
    usedTokens += cost;
    if (usedTokens >= maxTokens) break;
  }

  if (canUseCache && cacheDirty) {
    try {
      mkdirSync(join(kstackDir, 'cache'), { recursive: true });
      withLock(cachePath, () => {
        const latest = loadCache(cachePath);
        replaceJson(cachePath, { version: CACHE_VERSION, entries: { ...latest.entries, ...cache.entries } });
      });
    } catch {
      // non-fatal
    }
  }

  const omittedCount = Math.max(0, allFiles.length - selected.length);
  return {
    ok: true,
    complete: !truncated && omittedCount === 0 && warnings.length === 0 && unreadable.length === 0,
    totalFiles: allFiles.length,
    selectedCount: selected.length,
    omittedCount,
    unreadable,
    estimatedTokens: usedTokens,
    maxTokens,
    cacheHits,
    warnings,
    files: selected,
  };
}

export function formatContext(result) {
  const lines = [
    `context | ${result.selectedCount}/${result.totalFiles} files | ~${result.estimatedTokens}/${result.maxTokens} tokens | omitted=${result.omittedCount}`,
  ];
  for (const w of result.warnings) lines.push(`  [WARN] ${w}`);
  for (const f of result.files) {
    const tag = f.reasons.length ? ` (${f.reasons.join(',')})` : '';
    const syms = f.symbols?.length ? ` -> [${f.symbols.join(', ')}]` : '';
    lines.push(`  ${f.path}${tag}${syms}`);
  }
  return lines.join('\n');
}

export function runContextCli(argv) {
  const { flags } = parseFlags(argv, 'context');
  const files = flags.files ? String(flags.files).split(',').map((s) => s.trim()).filter(Boolean) : [];
  const result = selectRelevantContext({
    cwd: process.cwd(),
    base: flags.base || null,
    files,
    query: flags.query || '',
    maxTokens: Number(flags['max-tokens'] || 800),
    includeSymbols: !flags['no-symbols'],
    readOnly: Boolean(flags['read-only']),
  });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  console.log(formatContext(result));
  return 0;
}
