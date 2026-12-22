import { readFileSync } from 'node:fs';
import { parseFlags } from './cli-utils.mjs';
import { PLAYBOOK_RULES, routeTask } from './route.mjs';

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

const playbooks = new Set(PLAYBOOK_RULES.map((rule) => rule.name));
const fields = new Set(['prompt', 'expectedPlaybook', 'expectedTier']);

function validateSuite(cases) {
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new Error('Expected a nonempty JSON array of evaluation cases');
  }
  for (const [index, item] of cases.entries()) {
    const label = `Case ${index + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`${label} must be an object`);
    }
    for (const key of Object.keys(item)) {
      if (!fields.has(key)) throw new Error(`${label} has unknown field "${key}"`);
    }
    if (typeof item.prompt !== 'string' || !item.prompt.trim()) {
      throw new Error(`${label} requires a nonempty string for prompt`);
    }
    if (!playbooks.has(item.expectedPlaybook)) {
      throw new Error(`${label} requires a recognized expectedPlaybook, got ${JSON.stringify(item.expectedPlaybook)}`);
    }
    if (Object.hasOwn(item, 'expectedTier') && ![0, 1, 2].includes(item.expectedTier)) {
      throw new Error(`${label} expectedTier must be 0, 1 or 2`);
    }
  }
}

function score(passed, total) {
  return { passed, total, passRate: total ? Number((100 * passed / total).toFixed(1)) : null };
}

export function runTriggerEval(cases = DEFAULT_TRIGGER_CASES) {
  validateSuite(cases);
  const failures = [];
  const covered = new Set();
  let playbookHits = 0;
  let tierHits = 0;
  let tierChecks = 0;
  for (const [index, item] of cases.entries()) {
    const { prompt, expectedPlaybook, expectedTier } = item;
    const { playbook: actualPlaybook, triage: { tier: actualTier } } = routeTask(prompt);
    covered.add(expectedPlaybook);
    const playbookOk = actualPlaybook === expectedPlaybook;
    const checkTier = expectedTier !== undefined;
    const tierOk = !checkTier || actualTier === expectedTier;
    if (playbookOk) playbookHits++;
    if (checkTier) {
      tierChecks++;
      if (tierOk) tierHits++;
    }
    if (!playbookOk || !tierOk) {
      failures.push({ caseNumber: index + 1, prompt, ok: false, expectedPlaybook, actualPlaybook, expectedTier, actualTier });
    }
  }

  return {
    ...score(cases.length - failures.length, cases.length),
    failed: failures.length,
    failures,
    playbookAccuracy: score(playbookHits, cases.length),
    tierAccuracy: score(tierHits, tierChecks),
    coverage: {
      covered: covered.size,
      total: playbooks.size,
      uncovered: [...playbooks].filter((name) => !covered.has(name)),
    },
  };
}

function formatScore({ passed, total, passRate }) {
  return total ? `${passed}/${total} (${passRate}%)` : 'N/A (no tier expectations)';
}

export function runEvalCli(argv) {
  const { flags, positional } = parseFlags(argv, 'eval');
  const file = positional[0] ?? null;
  const source = file === null ? 'builtin' : 'custom';
  const label = file === null ? source : `${source} ${JSON.stringify(file)}`;
  let report;
  try {
    if (positional.length > 1) throw new Error('Expected at most one cases.json file');
    const cases = file === null ? DEFAULT_TRIGGER_CASES : JSON.parse(readFileSync(file, 'utf8'));
    report = runTriggerEval(cases);
  } catch (error) {
    if (flags.json) console.log(JSON.stringify({ source, file, error: error.message }));
    else console.error(`[kstack eval] ${label}: ${error.message}`);
    return 2;
  }

  if (flags.json) {
    console.log(JSON.stringify({ source, file, ...report }, null, 2));
  } else {
    const { covered, total, uncovered } = report.coverage;
    console.log(`[kstack eval] ${label}`);
    console.log(`Playbook accuracy: ${formatScore(report.playbookAccuracy)}`);
    console.log(`Tier accuracy: ${formatScore(report.tierAccuracy)}`);
    console.log(`Combined accuracy: ${formatScore(report)}`);
    console.log(`Playbook coverage: ${covered}/${total} | Uncovered: ${uncovered.join(', ') || 'none'}`);
    for (const f of report.failures) {
      const expected = f.expectedTier === undefined ? f.expectedPlaybook : `${f.expectedPlaybook}, T${f.expectedTier}`;
      console.log(`  [FAIL] Case ${f.caseNumber} "${f.prompt}" expected (${expected}), got (${f.actualPlaybook}, T${f.actualTier})`);
    }
  }
  return report.failed === 0 ? 0 : 1;
}
