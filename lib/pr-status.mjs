import { spawnSync } from 'node:child_process';
import { parseFlags } from './cli-utils.mjs';

export function summarizePrPayload(pr) {
  const checks = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [];
  const failingChecks = checks
    .filter((c) => ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED'].includes(String(c.conclusion || c.state || '').toUpperCase()))
    .map((c) => c.name || c.context || 'unknown');
  const pendingChecks = checks
    .filter((c) => ['PENDING', 'IN_PROGRESS', 'QUEUED'].includes(String(c.status || c.state || '').toUpperCase()))
    .map((c) => c.name || c.context || 'unknown');

  return {
    number: pr.number,
    title: pr.title,
    url: pr.url,
    state: pr.state,
    isDraft: Boolean(pr.isDraft),
    mergeable: pr.mergeable || 'UNKNOWN',
    reviewDecision: pr.reviewDecision || 'NONE',
    totalChecks: checks.length,
    failingChecks,
    pendingChecks,
    readyToMerge:
      pr.state === 'OPEN' &&
      !pr.isDraft &&
      pr.mergeable === 'MERGEABLE' &&
      failingChecks.length === 0 &&
      pendingChecks.length === 0,
  };
}

export function runPrStatusCli(argv) {
  const { flags, positional } = parseFlags(argv, 'pr-status');
  const prRef = positional[0];
  const fields = 'number,title,url,state,isDraft,mergeable,reviewDecision,statusCheckRollup';
  const ghArgs = ['pr', 'view'];
  if (prRef) ghArgs.push(prRef);
  ghArgs.push('--json', fields);

  const res = spawnSync('gh', ghArgs, { encoding: 'utf8', cwd: process.cwd() });
  if (res.error || res.status !== 0) {
    const msg = (res.stderr || res.error?.message || 'gh pr view failed').trim();
    if (flags.json) {
      console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    } else {
      console.error(`[kstack pr-status] Unavailable: ${msg}`);
    }
    return 1;
  }

  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch (err) {
    console.error(`[kstack pr-status] Invalid JSON from gh: ${err.message}`);
    return 2;
  }

  const summary = summarizePrPayload(parsed);
  if (flags.json) {
    console.log(JSON.stringify(summary, null, 2));
    return summary.failingChecks.length > 0 ? 1 : 0;
  }

  console.log(
    `[kstack pr-status] #${summary.number} ${summary.state}${summary.isDraft ? ' (DRAFT)' : ''} | mergeable=${summary.mergeable} | review=${summary.reviewDecision} | ready=${summary.readyToMerge}`
  );
  console.log(`  title: ${summary.title}`);
  console.log(`  url:   ${summary.url}`);
  console.log(
    `  checks: ${summary.totalChecks} total | ${summary.failingChecks.length} failing | ${summary.pendingChecks.length} pending`
  );
  if (summary.failingChecks.length > 0) {
    console.log(`  failing: ${summary.failingChecks.join(', ')}`);
  }
  return summary.failingChecks.length > 0 ? 1 : 0;
}
