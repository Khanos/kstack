import { existsSync } from 'node:fs';
import { parseFlags, runGit } from './cli-utils.mjs';

export function parseWorktreePorcelain(text) {
  const entries = [];
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      if (current) entries.push(current);
      current = null;
      continue;
    }
    if (line.startsWith('worktree ')) {
      if (current) entries.push(current);
      current = { path: line.slice(9).trim(), head: '', branch: null, detached: false, prunable: false };
    } else if (current) {
      if (line.startsWith('HEAD ')) current.head = line.slice(5).trim().slice(0, 7);
      else if (line.startsWith('branch ')) current.branch = line.slice(7).trim().replace(/^refs\/heads\//, '');
      else if (line === 'detached') current.detached = true;
      else if (line.startsWith('prunable')) current.prunable = true;
    }
  }
  if (current) entries.push(current);
  return entries;
}

export function auditWorktrees(cwd = process.cwd(), defaultBranch = 'main') {
  const listRes = runGit(['worktree', 'list', '--porcelain'], cwd);
  if (!listRes.ok) {
    return { ok: false, error: listRes.stderr || 'Not a git repository', worktrees: [] };
  }

  const mergedRes = runGit(['branch', '--merged', defaultBranch], cwd);
  const mergedBranches = new Set(
    mergedRes.ok
      ? mergedRes.stdout
          .split('\n')
          .map((b) => b.replace(/^[*+\s]+/, '').trim())
          .filter(Boolean)
      : []
  );

  const raw = parseWorktreePorcelain(listRes.stdout);
  const worktrees = raw.map((wt, idx) => {
    const isPrimary = idx === 0;
    const exists = existsSync(wt.path);
    const statusRes = exists ? runGit(['status', '--porcelain'], wt.path) : { ok: false, stdout: '' };
    const dirtyCount = statusRes.ok && statusRes.stdout ? statusRes.stdout.split('\n').length : 0;
    const merged = wt.branch ? mergedBranches.has(wt.branch) : false;

    let classification = 'active';
    if (isPrimary) classification = 'primary';
    else if (!exists || wt.prunable) classification = 'stale-missing';
    else if (dirtyCount > 0) classification = 'dirty-keep';
    else if (merged) classification = 'safe-to-prune';
    else if (wt.detached) classification = 'detached-review';
    else classification = 'unmerged-active';

    return {
      ...wt,
      isPrimary,
      exists,
      dirtyCount,
      merged,
      classification,
    };
  });

  return {
    ok: true,
    defaultBranch,
    total: worktrees.length,
    safeToPrune: worktrees.filter((w) => w.classification === 'safe-to-prune' || w.classification === 'stale-missing'),
    worktrees,
  };
}

export function runWorktreeCli(argv) {
  const { flags, positional } = parseFlags(argv, 'worktree');
  const sub = positional[0] || 'audit';
  const cwd = process.cwd();
  const base = String(flags.base || 'main');

  const audit = auditWorktrees(cwd, base);
  if (!audit.ok) {
    console.error(`Error: ${audit.error}`);
    return 2;
  }

  if (sub === 'prune') {
    const apply = Boolean(flags.apply);
    const targets = audit.safeToPrune;
    if (targets.length === 0) {
      console.log('[kstack worktree] No safe-to-prune worktrees found.');
      return 0;
    }
    const actions = [];
    for (const wt of targets) {
      if (apply) {
        const res = wt.exists
          ? runGit(['worktree', 'remove', wt.path], cwd)
          : runGit(['worktree', 'prune'], cwd);
        actions.push({ path: wt.path, removed: res.ok, error: res.ok ? null : res.stderr });
      } else {
        actions.push({ path: wt.path, dryRun: true, classification: wt.classification });
      }
    }
    if (flags.json) {
      console.log(JSON.stringify({ apply, actions }, null, 2));
      return 0;
    }
    console.log(apply ? `[kstack worktree] Pruned ${actions.length} worktree(s):` : '[kstack worktree] Dry-run (pass --apply to remove):');
    for (const a of actions) {
      console.log(`  - ${a.path} (${apply ? (a.removed ? 'removed' : `failed: ${a.error}`) : a.classification})`);
    }
    return 0;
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
