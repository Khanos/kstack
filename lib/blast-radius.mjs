import { readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join, relative, posix } from 'node:path';
import { parseFlags, runGit } from './cli-utils.mjs';

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.venv', '__pycache__', '.kstack', 'coverage']);
const SCAN_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.rb', '.java', '.mts', '.cts']);
const TEST_RE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$/i;

const JS_EXTS = ['.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.mts', '.cts'];
const slash = (path) => path.replace(/\\/g, '/');

function listSourceFiles(root, scan) {
  const files = [];
  function walk(dir) {
    let names;
    try {
      names = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    } catch {
      scan.unreadable.push(slash(relative(root, dir)) || '.');
      return;
    }
    for (const entry of names) {
      if (scan.truncated) return;
      const full = join(dir, entry.name);
      if (entry.isDirectory() && !IGNORE_DIRS.has(entry.name)) walk(full);
      if (!entry.isFile() || !SCAN_EXTS.has(extname(entry.name))) continue;
      if (files.length >= scan.maxFiles) {
        scan.truncated = true;
        return;
      }
      files.push(slash(relative(root, full)));
    }
  }
  walk(root);
  return files;
}

// Extract literal module references. Skip comments and unrelated quoted strings.
function jsImports(source) {
  const matches = [];
  const tokens = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|\b(?:import\s*(?:\(\s*)?|require\s*\(\s*|from\s*)['"]([^'"\n]+)['"]|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\.|[^\x60\\])*\x60/g;
  for (const match of source.matchAll(tokens)) {
    if (match[1]) matches.push(match[1]);
  }
  return matches;
}

function resolveRelative(file, spec, known) {
  const path = posix.join(posix.dirname(file), spec.split(/[?#]/)[0]);
  if (known.has(path)) return path;
  const tsPath = path.replace(/\.([mc]?)js$/, '.$1ts');
  const choices = [...(tsPath !== path ? [tsPath, tsPath + 'x'] : []), ...JS_EXTS.map((ext) => path + ext),
    ...JS_EXTS.map((ext) => path + '/index' + ext)];
  return choices.find((candidate) => known.has(candidate));
}

export function analyzeBlastRadius(changedFiles, cwd = process.cwd(), maxFiles = 800, enumerate = listSourceFiles) {
  const normalizedChanged = [...new Set(changedFiles.filter(Boolean).map((f) => posix.normalize(slash(f))))];
  const changed = new Set(normalizedChanged);
  const scan = { maxFiles, scanned: 0, truncated: false, unreadable: [] };
  const files = enumerate(cwd, scan, IGNORE_DIRS, SCAN_EXTS);
  const known = new Set([...files, ...changed]);
  const dependents = new Map();
  const candidates = new Map();
  const impactedTests = new Set();

  function record(map, target, file) {
    if (file === target) return;
    if (!map.has(target)) map.set(target, new Set());
    map.get(target).add(file);
    if (TEST_RE.test(file) || /(?:^|\/)test_.*\.py$|_test\.(py|go)$/.test(file)) impactedTests.add(file);
  }

  for (const file of files) {
    let source;
    try {
      source = readFileSync(join(cwd, file), 'utf8');
      scan.scanned++;
    } catch {
      scan.unreadable.push(file);
      continue;
    }
    const refs = JS_EXTS.includes(extname(file)) ? jsImports(source)
      : source.split(/\r?\n/).filter((line) => /^\s*(?:from|import|use|mod|require|pub use)\b/.test(line));
    for (const ref of refs) {
      if (/^\.\.?\//.test(ref)) {
        const target = resolveRelative(file, ref, known);
        if (changed.has(target)) record(dependents, target, file);
        continue;
      }
      const words = ref.split(/[^a-zA-Z0-9_-]+/);
      for (const target of changed) {
        const stem = basename(target, extname(target));
        if (words.includes(stem)) record(candidates, target, file);
      }
    }
  }
  const serialize = (map) => Object.fromEntries([...map].map(([key, set]) => [key, [...set].sort()]));
  scan.complete = !scan.truncated && scan.unreadable.length === 0;
  const totalDependents = new Set([...dependents.values()].flatMap((set) => [...set])).size;
  const risk =
    totalDependents >= 10 || normalizedChanged.length >= 8
      ? 'high'
      : totalDependents >= 3 || normalizedChanged.length >= 4
        ? 'medium'
        : 'low';

  return {
    changedFiles: normalizedChanged,
    totalDependents,
    risk: risk === 'high' || (scan.complete && !candidates.size) ? risk : 'unknown',
    scan,
    candidates: serialize(candidates),
    impactedTests: [...impactedTests].sort(),
    byTarget: serialize(dependents),
  };
}

export function runBlastRadiusCli(argv) {
  const { flags } = parseFlags(argv, 'blast-radius');
  let cwd = process.cwd();

  let files = [];
  if (flags.files) {
    files = String(flags.files).split(',').map((s) => s.trim()).filter(Boolean);
  } else {
    const root = runGit(['rev-parse', '--show-toplevel'], cwd);
    if (!root.ok) {
      console.error(root.stderr);
      return 2;
    }
    cwd = root.stdout;
    const gitArgs = ['diff', '--name-only', '-z', '--no-renames'];
    if (flags.staged) gitArgs.push('--cached');
    else if (flags.base) gitArgs.push('--end-of-options', flags.base);
    gitArgs.push('--');
    const res = runGit(gitArgs, cwd, { raw: true });
    if (!res.ok) {
      console.error(`Error: ${res.stderr}`);
      return 2;
    }
    files = res.stdout ? res.stdout.split('\0').filter(Boolean) : [];
  }

  if (!flags.json && files.length === 0) {
    console.log('[kstack blast-radius] No changed files to analyze (pass --files a,b or --base main).');
    return 0;
  }

  const result = analyzeBlastRadius(files, cwd, flags['max-files']);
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
  if (!result.scan.complete) console.log('Incomplete scan:', JSON.stringify(result.scan));
  for (const [target, deps] of Object.entries(result.candidates)) {
    console.log('  Possible references to ' + target + ': ' + deps.join(', '));
  }
  if (result.impactedTests.length > 0) {
    console.log(`  tests to run: ${result.impactedTests.join(', ')}`);
  }
  return 0;
}
