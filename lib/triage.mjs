import { activeText } from './intent.mjs';
import { parseFlags } from './cli-utils.mjs';

const TIER_0_PATTERNS = [
  /\b(misspelled|typo|typos|spelling|rename\s+\w+|comment|copy\s+change|bump\s+version|format|lint\s+fix|whitespace|readme\s+typo)\b/i,
  /\b(one[\s-]line|1[\s-]line|quick\s+fix|trivial|minor\s+tweak)\b/i,
];

const TIER_2_PATTERNS = [
  /\b(?:concurren\w*|role.based|access controls?|credit card|withdrawals?|money transfer|cross.tenant|another tenant|private invoices?|permissions?|access policy)\b/i,
  /\b(?:bottleneck|disposable|throwaway|multi.phase|into phases|ranking metric|independent tickets|pr stack autonomously)\b/i,
  /\b(?:evaluate|measure|compare)\b.*\b(?:skill|prompt|approaches)\b/i,
  /\b(?:decide what|no success criteria)\b/i,
  /\b(architect|architecture|migration|migrate|rewrite|redesign|multi[\s-]phase|distributed|concurren|race\s+condition|deadlock)\b/i,
  /\b(security|auth|authentication|authorization|oauth|jwt|encryption|payment|billing|database\s+schema|schema\s+change)\b/i,
  /\b(perf|performance|latency|memory\s+leak|profil|benchmark|hillclimb|autopilot|overnight|eval)\b/i,
  /\b(ambiguous|unclear|not\s+sure|trade[\s-]?off|compare\s+approaches|prototype)\b/i,
];

export function evaluateTriage(goal, options = {}) {
  if (options.tier !== undefined) {
    const forced = Number(options.tier);
    if ([0, 1, 2].includes(forced)) {
      return buildTriageResult(forced, `Explicitly forced to Tier ${forced}`);
    }
  }

  const text = activeText(goal || '');
  const fileCount = options.files !== undefined ? Number(options.files) : null;

  if (fileCount !== null && !Number.isNaN(fileCount)) {
    if (fileCount >= 5) {
      return buildTriageResult(2, `Touches ${fileCount} files (>=5 triggers Tier 2)`);
    }
  }

  for (const re of TIER_2_PATTERNS) {
    const m = text.match(re);
    if (m) {
      return buildTriageResult(2, `Matched high-risk/complex signal: "${m[0]}"`);
    }
  }

  for (const re of TIER_0_PATTERNS) {
    const m = text.match(re);
    if (m && (fileCount === null || fileCount <= 1)) {
      return buildTriageResult(0, `Matched trivial signal: "${m[0]}"`);
    }
  }

  if (fileCount === 1 && text.length < 80) {
    return buildTriageResult(0, 'Single-file concise task');
  }

  return buildTriageResult(1, 'Standard engineering task (default Tier 1)');
}

function buildTriageResult(tier, reason) {
  const configs = {
    0: {
      tier: 0,
      label: 'Trivial (Fast Path)',
      reason,
      playbookRequired: false,
      subagentsRecommended: false,
      modelTier: 'fast',
      workflow: [
        'Edit directly (smallest change)',
        'Run 1 deterministic check via `kstack verify -- <cmd>`',
        'Reply concisely with evidence',
      ],
    },
    1: {
      tier: 1,
      label: 'Standard',
      reason,
      playbookRequired: true,
      subagentsRecommended: false,
      modelTier: 'standard',
      workflow: [
        'Run `kstack route --init "<goal>"` to load 1 playbook',
        'Execute playbook steps in order, updating `kstack state`',
        'Verify with `kstack verify -- <cmd>` and clean diff with `kstack deslop`',
      ],
    },
    2: {
      tier: 2,
      label: 'Complex / High-Risk (Full kstack-mode)',
      reason,
      playbookRequired: true,
      subagentsRecommended: true,
      modelTier: 'frontier-lead + fast-subagents',
      workflow: [
        'Run `kstack route --init "<goal>"` + `kstack repo-map`',
        'Apply Intake skills (`attack-the-premise` / `interrogate` / `reframe`) before coding',
        'Design boundaries (`architect`) before delegating slices to subagents (<=200 token summary contract)',
        'Gate completion on `kstack verify`, `kstack deslop`, and `kstack unslop`',
      ],
    },
  };
  return configs[tier];
}

export function runTriageCli(argv) {
  const { flags, positional } = parseFlags(argv, 'triage');
  const goal = positional.join(' ').trim();
  if (!goal && flags.tier === undefined) {
    console.error('Usage: kstack triage "<goal>" [--files N] [--tier 0|1|2] [--json]');
    return 2;
  }

  const result = evaluateTriage(goal, {
    files: flags.files,
    tier: flags.tier,
  });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  console.log(`Tier ${result.tier} — ${result.label}`);
  console.log(`Reason: ${result.reason}`);
  console.log(`Playbook: ${result.playbookRequired ? 'yes' : 'skip (fast path)'} | Subagents: ${result.subagentsRecommended ? 'recommended' : 'no'} | Model: ${result.modelTier}`);
  console.log('Workflow:');
  for (const step of result.workflow) {
    console.log(`  - ${step}`);
  }
  return 0;
}
