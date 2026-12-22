import { existsSync } from 'node:fs';
import { parseFlags, runGit } from './cli-utils.mjs';

export function parseWorktreePorcelain(text) {
  const entries = [];
  let current = null;
  for (const line of text.split(text.includes('\0') ? '\0' : /\r?\n/)) {
    if (!line.trim()) {
      if (current) entries.push(current);
      current = null;
      continue;
    }
    if (line.startsWith('worktree ')) {
      if (current) entries.push(current);
      current = { path: line.slice(9), head: '', branch: null, detached: false, prunable: false };
    } else if (current) {
      if (line.startsWith('HEAD ')) current.head = line.slice(5).trim().slice(0, 7);
      else if (line.startsWith('branch ')) current.branch = line.slice(7).trim().replace(/^refs\/heads\//, '');
      else if (line.startsWith('locked')) current.locked = true;
      else if (line === 'detached') current.detached = true;
      else if (line.startsWith('prunable')) current.prunable = true;
    }
  }
  if (current) entries.push(current);
  return entries;
}

export function auditWorktrees(cwd = process.cwd(), defaultBranch = 'main') {
  const list = runGit(['worktree', 'list', '--porcelain', '-z'], cwd, { raw: true });
  const base = runGit(['rev-parse', '--verify', '--end-of-options', defaultBranch + '^{commit}'], cwd);
  const current = runGit(['rev-parse', '--show-toplevel'], cwd, { raw: true });
  for (const result of [list, base, current]) {
    if (!result.ok) return { ok: false, error: result.stderr || 'Cannot verify worktrees or base', worktrees: [] };
  }
  const worktrees = parseWorktreePorcelain(list.stdout).map((wt, index) => {
    const isPrimary = index === 0;
    const exists = existsSync(wt.path);
    const root = exists && runGit(['rev-parse', '--show-toplevel'], wt.path, { raw: true });
    const status = root.ok && root.stdout === wt.path + '\n'
      ? runGit(['status', '--porcelain', '--untracked-files=all', '--ignored', '--ignore-submodules=none'], wt.path)
      : { ok: false, stderr: 'Cannot verify worktree root' };
    const dirtyCount = status.ok ? status.stdout.split('\n').filter(Boolean).length : null;
    const merged = Boolean(wt.branch && status.ok &&
      runGit(['merge-base', '--is-ancestor', 'HEAD', base.stdout], wt.path).ok);
    let classification = 'unmerged-active';
    if (isPrimary) classification = 'primary';
    else if (wt.locked) classification = 'locked-keep';
    else if (current.stdout === wt.path + '\n') classification = 'current-keep';
    else if (wt.branch === defaultBranch) classification = 'base-keep';
    else if (!exists || wt.prunable) classification = 'stale-missing';
    else if (!status.ok) classification = 'unknown-keep';
    else if (dirtyCount > 0) classification = 'dirty-keep';
    else if (wt.detached) classification = 'detached-review';
    else if (merged) classification = 'safe-to-prune';
    return { ...wt, isPrimary, exists, dirtyCount, merged, classification, statusError: status.stderr || null };
  });
  const safeToPrune = worktrees.filter((w) => w.classification === 'safe-to-prune');
  return { ok: true, defaultBranch, total: worktrees.length, safeToPrune, worktrees };
}

export function runWorktreeCli(argv) {
  const { flags, positional } = parseFlags(argv, 'worktree');
  const sub = positional[0] || 'audit';
  if (!['audit', 'prune'].includes(sub)) return 2;
  const cwd = process.cwd();
  const base = flags.base || 'main';
  const audit = auditWorktrees(cwd, base);
  if (!audit.ok) {
    if (flags.json) console.log(JSON.stringify(audit));
    else console.error(audit.error);
    return 2;
  }

  if (sub === 'prune') {
    const apply = flags.apply;
    const actions = audit.safeToPrune.map((wt) => {
      if (!apply) return { path: wt.path, dryRun: true, classification: wt.classification };
      const fresh = auditWorktrees(cwd, base);
      const safe = fresh.ok && fresh.safeToPrune.some((entry) =>
        entry.path === wt.path && entry.branch === wt.branch && entry.head === wt.head);
      if (!safe) return { path: wt.path, removed: false, error: fresh.error || 'Worktree changed or no longer safe' };
      const res = runGit(['worktree', 'remove', '--', wt.path], cwd);
      return { path: wt.path, removed: res.ok, error: res.ok ? null : res.stderr || 'Removal failed' };
    });
    const failed = actions.filter((action) => action.removed === false).length;
    if (flags.json) console.log(JSON.stringify({ failed, apply, actions }, null, 2));
    else {
      console.log(apply ? 'Removed ' + (actions.length - failed) + ' worktree(s)' : 'Dry run. Pass --apply to remove.');
      for (const item of actions) console.log(item.path, item.error || item.classification || 'removed');
    }
    return failed ? 1 : 0;
  }

  if (flags.json) {
    console.log(JSON.stringify(audit, null, 2));
    return 0;
  }

  console.log(`[kstack worktree] ${audit.total} worktree(s) | ${audit.safeToPrune.length} safe-to-prune (base=${base})`);
  for (const wt of audit.worktrees) {
    console.log(
      `  [${wt.classification.padEnd(15)}] ${wt.branch || 'detached'} (${wt.head}) dirty=${wt.dirtyCount} -> ${wt.path}`
    );
  }
  return 0;
}
