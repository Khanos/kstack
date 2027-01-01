import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export function getKstackRoot() {
  return resolve(__dirname, '..');
}

export class UsageError extends Error {}

const schemas = {
  triage: { files: 'count', tier: 'tier' },
  route: { files: 'count', tier: 'tier', playbook: 'string', init: 'boolean' },
  state: {
    playbook: 'string', goal: 'string', tier: 'tier', evidence: 'string',
    reason: 'string', next: 'string', live: 'boolean', context: 'boolean', 'require-fresh': 'boolean',
  },
  verify: {
    'max-lines': 'positive', 'timeout-ms': 'timeout', shell: 'boolean',
    'no-log': 'boolean', 'no-dedupe': 'boolean', quiet: 'boolean', role: 'string', step: 'positive',
  },
  progress: { tail: 'positive' },
  gate: {
    tier: 'tier', base: 'string', staged: 'boolean', 'read-only': 'boolean',
    'with-linter': 'boolean', 'with-tier2': 'boolean', lcov: 'string',
    'allow-console': 'boolean', 'require-tool': 'string', 'max-added': 'positive', warn: 'boolean',
  },
  handoff: { stdin: 'boolean', mode: 'string', allowed: 'string', 'baseline-dirty': 'string' },
  context: {
    base: 'string', files: 'string', query: 'string',
    'max-tokens': 'positive', 'no-symbols': 'boolean', 'read-only': 'boolean',
  },
  doctor: { 'require-tool': 'string' },
  deslop: {
    'require-tool': 'string', 'secret-scan': 'boolean',
    staged: 'boolean', base: 'string', fix: 'boolean', 'dry-run': 'boolean', 'max-added': 'positive', warn: 'boolean',
    'allow-console': 'boolean', 'include-tests': 'boolean', 'with-linter': 'boolean', 'with-tier2': 'boolean',
  },
  unslop: { text: 'string', warn: 'boolean' },
  'repo-map': { dir: 'string', 'max-files': 'positive', symbols: 'boolean' },
  'audit-skills': { compare: 'string' },
  worktree: { base: 'string', apply: 'boolean' },
  'blast-radius': { 'max-files': 'positive', base: 'string', files: 'string', staged: 'boolean' },
  'pr-status': {},
  bench: { runs: 'positive', warmup: 'count', compare: 'string', save: 'string' },
  'spec-check': { 'spec-kit': 'boolean', tests: 'string', results: 'string' },
  queue: { 'depends-on': 'string', playbook: 'string', branch: 'string', mode: 'string', status: 'string', pr: 'string', evidence: 'string' },
  eval: { suite: 'string' },
  setup: { target: 'string', apply: 'boolean' },
  'skill-ci': { 'max-tokens': 'positive', 'warn-budget': 'boolean' },
  tamper: { staged: 'boolean', base: 'string', warn: 'boolean' },
  'guard-bash': { command: 'string', stdin: 'boolean', warn: 'boolean', harness: 'string', block: 'boolean' },
  'doc-check': { staged: 'boolean', base: 'string', 'no-symbols': 'boolean', secrets: 'boolean', warn: 'boolean' },
  'diff-cov': { lcov: 'string', min: 'count', staged: 'boolean', base: 'string', 'require-all': 'boolean', warn: 'boolean' },
  mutant: { file: 'string', find: 'string', replace: 'allow-empty', test: 'string', cmd: 'string', 'timeout-ms': 'timeout' },
  crap: { lcov: 'string', 'max-cc': 'positive', 'max-crap': 'positive', staged: 'boolean', base: 'string', all: 'boolean', warn: 'boolean' },
};

const ranges = {
  positive: [1, Number.MAX_SAFE_INTEGER],
  count: [0, Number.MAX_SAFE_INTEGER],
  tier: [0, 2],
  timeout: [1, 2147483647],
};

function parseValue(key, type, raw) {
  if (type === 'boolean') {
    if (raw === undefined || raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
    throw new UsageError(`--${key} accepts true, false, 1 or 0`);
  }
  if (type === 'allow-empty') {
    if (raw === undefined) throw new UsageError(`--${key} requires a value`);
    return raw;
  }
  if (!raw?.trim()) throw new UsageError(`--${key} requires a value`);
  if (type === 'string') return raw;

  const [min, max] = ranges[type];
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || value < min || value > max) {
    throw new UsageError(`--${key} requires an integer from ${min} to ${max}`);
  }
  return value;
}

function similarFlag(key, candidate) {
  if (Math.abs(key.length - candidate.length) > 1) return false;
  let i = 0;
  while (i < key.length && key[i] === candidate[i]) i++;
  if (key.length === candidate.length) return key.slice(i + 1) === candidate.slice(i + 1);
  if (key.length > candidate.length) return key.slice(i + 1) === candidate.slice(i);
  return key.slice(i) === candidate.slice(i + 1);
}

export function parseFlags(argv, command) {
  const schema = { json: 'boolean', ...schemas[command] };
  const flags = {};
  const positional = [];
  let passthrough = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      const rest = argv.slice(i + 1);
      if (command === 'verify' || command === 'bench') passthrough = rest;
      else positional.push(...rest);
      break;
    }
    if (!arg.startsWith('-') || arg === '-') {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq < 0 ? arg : arg.slice(0, eq);
    const key = name.slice(2);
    if (!name.startsWith('--') || !Object.hasOwn(schema, key)) {
      const hint = Object.keys(schema).find((candidate) => similarFlag(key, candidate));
      throw new UsageError(`Unknown flag: ${name}` + (hint ? `. Did you mean --${hint}?` : ''));
    }
    if (Object.hasOwn(flags, key)) throw new UsageError(`Duplicate flag: ${name}`);
    const type = schema[key];
    let raw = eq < 0 ? undefined : arg.slice(eq + 1);
    if (type !== 'boolean' && eq < 0 && !argv[i + 1]?.startsWith('-')) raw = argv[++i];
    flags[key] = parseValue(key, type, raw);
  }

  for (const [key, type] of Object.entries(schema)) {
    if (type === 'boolean') flags[key] ??= false;
  }

  const limits = { setup: 1, worktree: 1, deslop: 0, doctor: 0, tamper: 0, 'doc-check': 0, mutant: 0, gate: 0 };
  if (Object.hasOwn(limits, command) && positional.length > limits[command]) {
    throw new UsageError('Unexpected argument. Use --flag=false for boolean values.');
  }
  return { flags, positional, passthrough };
}

export function runGit(args, cwd = process.cwd(), { raw = false } = {}) {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    ok: res.status === 0,
    status: res.status ?? 1,
    stdout: raw ? (res.stdout || '') : (res.stdout || '').trimEnd(),
    stderr: (res.stderr || '').trimEnd(),
  };
}

export function getGitContext(cwd = process.cwd()) {
  const head = runGit(['rev-parse', '--short', 'HEAD'], cwd);
  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  const status = runGit(['status', '--porcelain'], cwd);
  return {
    isRepo: branch.ok || status.ok,
    commit: head.ok ? head.stdout : 'no-commits',
    branch: branch.ok ? branch.stdout : 'unborn',
    dirtyCount: status.ok && status.stdout ? status.stdout.split('\n').length : 0,
  };
}

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}
