import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export function getKstackRoot() {
  return resolve(__dirname, '..');
}

export function parseFlags(argv) {
  const flags = {};
  const positional = [];
  const passthrough = [];

  let inPassthrough = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (inPassthrough) {
      passthrough.push(arg);
      continue;
    }
    if (arg === '--') {
      inPassthrough = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg.startsWith('-') && arg.length === 2) {
      flags[arg.slice(1)] = true;
    } else {
      positional.push(arg);
    }
  }

  return { flags, positional, passthrough };
}

export function runGit(args, cwd = process.cwd()) {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    ok: res.status === 0,
    status: res.status ?? 1,
    stdout: (res.stdout || '').trimEnd(),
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
