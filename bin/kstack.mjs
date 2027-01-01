#!/usr/bin/env node

import { UsageError } from '../lib/cli-utils.mjs';
import { runTriageCli } from '../lib/triage.mjs';
import { runRouteCli } from '../lib/route.mjs';
import { runStateCli } from '../lib/state.mjs';
import { runVerifyCli } from '../lib/verify.mjs';
import { runDoctorCli } from '../lib/doctor.mjs';
import { runDeslopCli } from '../lib/deslop.mjs';
import { runUnslopCli } from '../lib/unslop.mjs';
import { runRepoMapCli } from '../lib/repo-map.mjs';
import { runAuditSkillsCli } from '../lib/audit-skills.mjs';
import { runWorktreeCli } from '../lib/worktree.mjs';
import { runBlastRadiusCli } from '../lib/blast-radius.mjs';
import { runPrStatusCli } from '../lib/pr-status.mjs';
import { runBenchCli } from '../lib/bench.mjs';
import { runSpecCheckCli } from '../lib/spec-check.mjs';
import { runQueueCli } from '../lib/queue.mjs';
import { runEvalCli } from '../lib/eval.mjs';
import { runSetupCli } from '../lib/setup.mjs';
import { runSkillCiCli } from '../lib/skill-ci.mjs';
import { runTamperCli } from '../lib/tamper.mjs';
import { runGuardBashCli } from '../lib/guard-bash.mjs';
import { runDocCheckCli } from '../lib/doc-check.mjs';
import { runDiffCovCli } from '../lib/diff-cov.mjs';
import { runMutantCli } from '../lib/mutant.mjs';
import { runCrapCli } from '../lib/crap.mjs';
import { runProgressCli } from '../lib/events.mjs';
import { runGateCli } from '../lib/gate.mjs';
import { runHandoffCli } from '../lib/handoff.mjs';
import { runContextCli } from '../lib/context.mjs';

const HELP = `kstack — Deterministic-first, token-optimized agent workflows

Usage:
  kstack <command> [options]

Core Workflow:
  triage       "<goal>" [--files N] [--tier 0|1|2]         Classify into Tier 0/1/2 fast path
  route        "<goal>" [--playbook name] [--init]         Match 1 of 25 playbooks + intake principles
  state        <show|init|step|note|pause|freshness|reset> Manage .kstack/state.json checklist, freshness & pause card
  progress     [--tail N]                                  Show active live/orphaned workers & recent event log
  repo-map     [--max-files 50] [--symbols]                Compact ~300-500 token structural repo snapshot
  context      [--base <rev>] [--files a,b] [--query "..."] [--max-tokens 800] [--read-only]  Ranked relevant context snapshot

Verification & Quality Gates:
  verify       [--max-lines 40] [--timeout-ms N] [--no-log] [--no-dedupe] [--quiet] -- <cmd...>  Run command, gate exit code, dedupe failure signatures
  gate         [--tier 0|1|2] [--base <rev>|--staged] [--read-only] [--with-linter] [--with-tier2] [--lcov <p>] [--max-added N]  Unified single-diff quality gate
  handoff      check [<file>|--stdin] [--mode read-only|write] [--allowed a,b] [--baseline-dirty a,b]  Validate worker handoff evidence & scope
  doctor       [--require-tool name@x.y.z] [--json]        Inspect optional tools and versions
  deslop       [--staged [--secret-scan]] [--base HEAD] [--fix [--dry-run]] [--with-linter] [--with-tier2] [--require-tool name@x.y.z]  Fix added lines only (staged is read-only)
  tamper       [--staged] [--base <rev>] [--warn]          Detect deleted/skipped tests, weakened assertions, suppressions
  guard-bash   "<cmd>" [--stdin] [--warn]                  Flag git hook-bypass commands (--no-verify, -n, core.hooksPath)
  doc-check    [--staged] [--base <rev>] [--secrets] [--no-symbols] [--warn]  Check doc paths, line bounds, symbols & native secrets
  diff-cov     <lcov.info> [--min 80] [--staged] [--base <rev>] [--require-all] [--warn]  Check added-line LCOV coverage
  crap         [lcov.info] [--max-cc 10] [--max-crap 30] [--staged|--base <rev>|--all] [--warn]  Oxlint complexity & CRAP gate
  mutant       --file <f> --find <old> --replace <new> [--test a,b] [--cmd "<cmd>"]  Verify tests kill one exact mutation
  unslop       <file|--text "..."> [--warn]                Deterministic prose linter (buzzwords/filler/dashes)
  blast-radius [--base main] [--files a,b]                 Map callers, dependents, and impacted tests
  bench        [--runs 5] [--warmup 1] -- <cmd...>         Repeatable benchmark stats (median/p95/stddev)
  spec-check   <spec.md|rows.tsv> [--spec-kit] [--tests dir] [--results report.tap]  Check tagged test results

Git, PRs & Autonomy:
  worktree     <audit|prune> [--base main] [--apply]       Audit and safely prune merged/stale git worktrees
  pr-status    [pr-number]                                 Compact PR/CI/review-thread snapshot via gh
  queue        <show|add|update|ready|next|reset> [--depends-on Q1,Q2]                Manage .kstack/queue.json for autopilot stacks

Skills, Evals & Setup:
  eval         [cases.json | --suite all|<name>]          Score routing and triage by category
  audit-skills [--compare <upstream-dir>]                  Measure skill token footprint vs upstream
  skill-ci     [--max-tokens 700] [--warn-budget]            Validate frontmatter, links, budgets, and triggers
  setup        <status|install> [--target all] [--apply]   Install skills across Antigravity/Claude/Codex/Cursor
  help                                                     Show this help
`;

const [cmd, ...rest] = process.argv.slice(2);

const HANDLERS = {
  triage: runTriageCli,
  route: runRouteCli,
  state: runStateCli,
  verify: runVerifyCli,
  deslop: runDeslopCli,
  doctor: runDoctorCli,
  unslop: runUnslopCli,
  'repo-map': runRepoMapCli,
  'audit-skills': runAuditSkillsCli,
  worktree: runWorktreeCli,
  'blast-radius': runBlastRadiusCli,
  'pr-status': runPrStatusCli,
  bench: runBenchCli,
  'spec-check': runSpecCheckCli,
  queue: runQueueCli,
  eval: runEvalCli,
  setup: runSetupCli,
  'skill-ci': runSkillCiCli,
  tamper: runTamperCli,
  'guard-bash': runGuardBashCli,
  'doc-check': runDocCheckCli,
  'diff-cov': runDiffCovCli,
  mutant: runMutantCli,
  crap: runCrapCli,
  progress: runProgressCli,
  gate: runGateCli,
  handoff: runHandoffCli,
  context: runContextCli,
};

if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
  console.log(HELP);
  process.exit(0);
}

const handler = HANDLERS[cmd];
if (!Object.hasOwn(HANDLERS, cmd)) {
  console.error(`Unknown command: ${cmd}\n`);
  console.log(HELP);
  process.exit(2);
}

try {
  process.exitCode = await handler(rest);
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  console.error(error.message);
  process.exitCode = 2;
}
