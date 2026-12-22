import { existsSync, readFileSync } from 'node:fs';
import { parseFlags } from './cli-utils.mjs';
import { routeTask } from './route.mjs';

export const DEFAULT_TRIGGER_CASES = [
  { prompt: 'Fix typo in README', expectedPlaybook: 'bug-fix', expectedTier: 0 },
  { prompt: 'Users get randomly logged out after 10 minutes', expectedPlaybook: 'bug-fix', expectedTier: 1 },
  { prompt: 'API latency spikes under load', expectedPlaybook: 'perf-issue', expectedTier: 2 },
  { prompt: 'Add rate limiting to our public API', expectedPlaybook: 'feature', expectedTier: 1 },
  { prompt: 'Refactor auth middleware to remove duplicate wrappers', expectedPlaybook: 'refactoring', expectedTier: 2 },
  { prompt: 'How does the token refresh lock work?', expectedPlaybook: 'investigation', expectedTier: 1 },
  { prompt: 'Review this PR before merging', expectedPlaybook: 'code-review', expectedTier: 1 },
  { prompt: 'Prototype two layouts to decide which feels better', expectedPlaybook: 'prototype', expectedTier: 2 },
  { prompt: 'Hillclimb our eval score against baseline', expectedPlaybook: 'hillclimb', expectedTier: 2 },
  { prompt: 'Compare libraries for WebSocket reconnection', expectedPlaybook: 'research', expectedTier: 1 },
  { prompt: 'Interview me to align on requirements first', expectedPlaybook: 'alignment', expectedTier: 1 },
  { prompt: 'Clean up merged git worktrees to free disk space', expectedPlaybook: 'worktree-cleanup', expectedTier: 1 },
  { prompt: 'Babysit PR #42 until CI is green', expectedPlaybook: 'babysit', expectedTier: 1 },
  { prompt: 'Pause safely so I can continue tomorrow', expectedPlaybook: 'pause-safely', expectedTier: 1 },
  { prompt: 'Resume work from our last session', expectedPlaybook: 'session-pickup', expectedTier: 1 },
  { prompt: 'Open a PR for this branch', expectedPlaybook: 'opening-a-pr', expectedTier: 1 },
  { prompt: 'Land the green PR stack', expectedPlaybook: 'shipping', expectedTier: 1 },
  { prompt: 'Create a multi-phase plan for database migration', expectedPlaybook: 'multi-phase-plan', expectedTier: 2 },
  { prompt: 'Match the Figma mock for visual parity', expectedPlaybook: 'visual-parity', expectedTier: 1 },
  { prompt: 'Run runtime forensics on this idle CPU spin', expectedPlaybook: 'runtime-forensics', expectedTier: 1 },
  { prompt: 'Analyze this cpuprofile trace forensics artifact', expectedPlaybook: 'trace-forensics', expectedTier: 1 },
  { prompt: 'Author a new SKILL.md for deployments', expectedPlaybook: 'authoring-a-skill', expectedTier: 1 },
  { prompt: 'Run an eval on our prompt changes', expectedPlaybook: 'eval', expectedTier: 2 },
  { prompt: 'Run until done autonomously on this task', expectedPlaybook: 'autonomous-run', expectedTier: 1 },
  { prompt: 'Autopilot-full this queue of PRs to merge', expectedPlaybook: 'autopilot-full', expectedTier: 2 },
  { prompt: 'Autopilot-stack these PRs without merging', expectedPlaybook: 'autopilot-stack', expectedTier: 2 },
];

export function runTriggerEval(cases = DEFAULT_TRIGGER_CASES) {
  const results = [];
  let passed = 0;

  for (const c of cases) {
    const routed = routeTask(c.prompt);
    const pbOk = routed.playbook === c.expectedPlaybook;
    const tierOk = c.expectedTier === undefined || routed.triage.tier === c.expectedTier;
    const ok = pbOk && tierOk;
    if (ok) passed += 1;
    results.push({
      prompt: c.prompt,
      ok,
      expectedPlaybook: c.expectedPlaybook,
      actualPlaybook: routed.playbook,
      expectedTier: c.expectedTier,
      actualTier: routed.triage.tier,
    });
  }

  return {
    total: cases.length,
    passed,
    failed: cases.length - passed,
    passRate: Number(((passed / Math.max(1, cases.length)) * 100).toFixed(1)),
    failures: results.filter((r) => !r.ok),
  };
}

export function runEvalCli(argv) {
  const { flags, positional } = parseFlags(argv, 'eval');
  let cases = DEFAULT_TRIGGER_CASES;

  if (positional[0] && existsSync(positional[0])) {
    cases = JSON.parse(readFileSync(positional[0], 'utf8'));
  }

  const report = runTriggerEval(cases);
  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
    return report.failed === 0 ? 0 : 1;
  }

  console.log(`[kstack eval] ${report.passed}/${report.total} trigger cases passed (${report.passRate}%)`);
  for (const f of report.failures) {
    console.log(
      `  [FAIL] "${f.prompt}" -> expected (${f.expectedPlaybook}, T${f.expectedTier}), got (${f.actualPlaybook}, T${f.actualTier})`
    );
  }
  return report.failed === 0 ? 0 : 1;
}
