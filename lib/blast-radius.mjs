import { readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import { parseFlags, runGit } from './cli-utils.mjs';

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.venv', '__pycache__', '.kstack', 'coverage']);
const SCAN_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.rb', '.java', '.md']);
const TEST_RE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$/i;

function listSourceFiles(rootDir, maxFiles = 800) {
  const out = [];
  function walk(dir) {
    if (out.length >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= maxFiles) break;
      if (IGNORE_DIRS.has(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && SCAN_EXTS.has(extname(e.name))) out.push(full);
    }
  }
  walk(rootDir);
  return out;
}

export function analyzeBlastRadius(changedFiles, cwd = process.cwd()) {
  const normalizedChanged = [...new Set(changedFiles.map((f) => f.replace(/\\/g, '/').trim()).filter(Boolean))];
  const allFiles = listSourceFiles(cwd);
  const changedSet = new Set(normalizedChanged);

  const stems = normalizedChanged.map((f) => {
    const base = basename(f, extname(f));
    return { file: f, base, fullBase: basename(f) };
  });

  const dependents = new Map();
  const impactedTests = new Set();

  for (const fullPath of allFiles) {
    const rel = relative(cwd, fullPath).replace(/\\/g, '/');
    if (changedSet.has(rel)) continue;
    let content;
    try {
      content = readFileSync(fullPath, 'utf8');
    } catch {
      continue;
    }

    for (const target of stems) {
      if (target.base.length < 3) continue;
      const escaped = target.base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const importRe = new RegExp(`(['"/])${escaped}(\\.[a-z]+)?(['"])|\\bfrom\\s+[^\\n]*\\b${escaped}\\b`, 'i');
      if (importRe.test(content)) {
        if (!dependents.has(target.file)) dependents.set(target.file, []);
        dependents.get(target.file).push(rel);
        if (TEST_RE.test(rel)) impactedTests.add(rel);
      }
    }
  }

  const totalDependents = new Set([...dependents.values()].flat()).size;
  const risk =
    totalDependents >= 10 || normalizedChanged.length >= 8
      ? 'high'
      : totalDependents >= 3 || normalizedChanged.length >= 4
        ? 'medium'
        : 'low';

  return {
    changedFiles: normalizedChanged,
    totalDependents,
    risk,
    impactedTests: [...impactedTests].sort(),
    byTarget: Object.fromEntries([...dependents.entries()].map(([k, v]) => [k, v.sort()])),
  };
}

export function runBlastRadiusCli(argv) {
  const { flags } = parseFlags(argv, 'blast-radius');
  const cwd = process.cwd();

  let files = [];
  if (flags.files) {
    files = String(flags.files).split(',').map((s) => s.trim()).filter(Boolean);
  } else {
    const gitArgs = flags.staged
      ? ['diff', '--cached', '--name-only']
      : flags.base
        ? ['diff', '--name-only', String(flags.base)]
        : ['diff', '--name-only'];
    const res = runGit(gitArgs, cwd);
    if (!res.ok) {
      console.error(`Error: ${res.stderr}`);
      return 2;
    }
    files = res.stdout ? res.stdout.split('\n').filter(Boolean) : [];
  }

  if (files.length === 0) {
    console.log('[kstack blast-radius] No changed files to analyze (pass --files a,b or --base main).');
    return 0;
  }

  const result = analyzeBlastRadius(files, cwd);
  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  console.log(
    `[kstack blast-radius] risk=${result.risk.toUpperCase()} | changed=${result.changedFiles.length} | dependents=${result.totalDependents} | tests=${result.impactedTests.length}`
  );
  for (const [target, deps] of Object.entries(result.byTarget)) {
    console.log(`  ${target} -> ${deps.length} caller(s): ${deps.slice(0, 8).join(', ')}${deps.length > 8 ? ' ...' : ''}`);
  }
  if (result.impactedTests.length > 0) {
    console.log(`  tests to run: ${result.impactedTests.join(', ')}`);
  }
  return 0;
}
