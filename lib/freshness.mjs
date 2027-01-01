import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runGit } from './cli-utils.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function isIgnoredInternal(path) {
  return path === '.kstack' || path.startsWith('.kstack/');
}

function hashUntracked(cwd, files) {
  const hash = createHash('sha256');
  for (const rel of files) {
    hash.update(rel + '\0');
    const full = join(cwd, rel);
    try {
      const stat = lstatSync(full);
      if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= 2 * 1024 * 1024) {
        hash.update(readFileSync(full));
      } else {
        hash.update(`${stat.size}:${stat.mtimeMs}`);
      }
    } catch {
      hash.update('missing');
    }
    hash.update('\0');
  }
  return hash.digest('hex');
}

function parseNameList(stdout) {
  return stdout ? stdout.split('\0').filter((p) => p && !isIgnoredInternal(p)) : [];
}

export function computeWorktreeFingerprint(cwd = process.cwd()) {
  const top = runGit(['rev-parse', '--show-toplevel'], cwd);
  if (!top.ok || !top.stdout) {
    return { ok: false, reason: 'Not a git repository', changedFiles: [] };
  }
  const repoRoot = top.stdout;
  const headRes = runGit(['rev-parse', 'HEAD'], repoRoot);
  const head = headRes.ok ? headRes.stdout : 'no-commits';

  const stagedDiff = runGit(['diff', '--cached', '--binary', '--no-ext-diff', '--', '.', ':!.kstack'], repoRoot, { raw: true });
  const unstagedDiff = runGit(['diff', '--binary', '--no-ext-diff', '--', '.', ':!.kstack'], repoRoot, { raw: true });
  const stagedNames = runGit(['diff', '--cached', '--name-only', '-z', '--', '.', ':!.kstack'], repoRoot, { raw: true });
  const unstagedNames = runGit(['diff', '--name-only', '-z', '--', '.', ':!.kstack'], repoRoot, { raw: true });
  const untrackedRes = runGit(['ls-files', '--others', '--exclude-standard', '-z'], repoRoot, { raw: true });

  if (!stagedDiff.ok || !unstagedDiff.ok || !untrackedRes.ok) {
    return { ok: false, reason: 'Failed to inspect git state', changedFiles: [] };
  }

  const untrackedFiles = parseNameList(untrackedRes.stdout).sort();
  const stagedFiles = parseNameList(stagedNames.stdout);
  const unstagedFiles = parseNameList(unstagedNames.stdout);
  const changedFiles = [...new Set([...stagedFiles, ...unstagedFiles, ...untrackedFiles])].sort();

  const stagedHash = sha256(stagedDiff.stdout);
  const unstagedHash = sha256(unstagedDiff.stdout);
  const untrackedHash = hashUntracked(repoRoot, untrackedFiles);
  const combined = sha256(`${head}\0${stagedHash}\0${unstagedHash}\0${untrackedHash}`);

  return {
    ok: true,
    head: head === 'no-commits' ? head : head.slice(0, 7),
    headFull: head,
    stagedHash,
    unstagedHash,
    untrackedHash,
    combined,
    changedFiles,
  };
}

export function checkVerificationFreshness(state, cwd = process.cwd()) {
  const rec = state?.lastVerification;
  if (!rec || rec.exitCode !== 0 || !rec.fingerprint?.ok || !rec.fingerprint?.combined) {
    return {
      status: 'unverified',
      reason: 'No passing verification recorded',
      command: rec?.command ?? null,
      verifiedAt: rec?.at ?? null,
      head: null,
      changedSince: [],
    };
  }
  const current = computeWorktreeFingerprint(cwd);
  if (!current.ok) {
    return {
      status: 'unverified',
      reason: current.reason || 'Unable to compute worktree fingerprint',
      command: rec.command,
      verifiedAt: rec.at,
      head: rec.fingerprint.head ?? null,
      changedSince: [],
    };
  }
  if (current.combined === rec.fingerprint.combined) {
    return {
      status: 'fresh',
      reason: null,
      command: rec.command,
      verifiedAt: rec.at,
      head: current.head,
      changedSince: [],
    };
  }

  const changedSince = [...new Set([...current.changedFiles, ...(rec.fingerprint.changedFiles ?? [])])].sort();

  const fileNote = changedSince.length > 0 ? changedSince : ['(worktree or HEAD changed)'];
  return {
    status: 'stale',
    reason: current.headFull !== rec.fingerprint.headFull ? 'HEAD moved since last verification' : 'Files changed since last verification',
    command: rec.command,
    verifiedAt: rec.at,
    head: current.head,
    verifiedHead: rec.fingerprint.head ?? null,
    changedSince: fileNote,
  };
}

export function fingerprintFileExists(cwd, relPath) {
  return existsSync(join(cwd, relPath));
}
