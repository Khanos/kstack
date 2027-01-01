import { activeText, selectIntent } from './intent.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getKstackRoot, parseFlags } from './cli-utils.mjs';
import { evaluateTriage } from './triage.mjs';
import { initState } from './state.mjs';

export const PLAYBOOK_RULES = [
  {
    name: 'autopilot-stack',
    patterns: [/\b(autopilot[\s-]stack|stack\s+them|don'?t\s+merge|without\s+merging)\b/i],
    summary: 'Build and verify a queue of PRs autonomously, then hand the green stack to the operator.',
    phasePrinciples: { intake: ['sequence-verifiable-units', 'guard-the-context-window'] },
  },
  {
    name: 'autopilot-full',
    patterns: [/\b(autopilot[\s-]full|full\s+autopilot|autopilot\s+this\s+queue|queue\s+of\s+prs)\b/i],
    summary: 'Run a queue of independent PRs from build through verification to merge.',
    phasePrinciples: { intake: ['separate-before-serializing-shared-state', 'prove-it-works'] },
  },
  {
    name: 'worktree-cleanup',
    patterns: [/\b(worktree|prune\s+worktrees|free\s+(up\s+)?(disk\s+)?space|old\s+simulators|disk\s+space)\b/i],
    summary: 'Audit and safely prune merged or stale git worktrees.',
    phasePrinciples: { intake: ['make-operations-idempotent', 'subtract-before-you-add'] },
  },
  {
    name: 'babysit',
    patterns: [/\b(babysit|drive\s+pr|ci\s+is\s+green|pr\s+#?\d+\s+until|merge[\s-]ready)\b/i],
    summary: 'Drive an open PR or stack to merge-ready through conflicts, review threads, and CI.',
    phasePrinciples: { intake: ['prove-it-works', 'never-block-on-the-human'] },
  },
  {
    name: 'pause-safely',
    patterns: [/\b(pause\s+safely|pause\s+session|suspend\s+work|continue\s+tomorrow)\b/i],
    summary: 'Snapshot current branch, progress, and next action into `.kstack/state.json`.',
    phasePrinciples: { intake: ['make-operations-idempotent', 'guard-the-context-window'] },
  },
  {
    name: 'opening-a-pr',
    patterns: [/\b(open\s+a?\s*pr|create\s+a?\s*pr|draft\s+a?\s*pr)\b/i],
    summary: 'Run blast-radius, deslop, verify, and open a clean pull request.',
    phasePrinciples: { intake: ['prove-it-works', 'minimize-reader-load'] },
  },
  {
    name: 'multi-phase-plan',
    patterns: [/\b(multi[\s-]phase\s+plan|phased\s+plan|plan\s+for\s+.+migration|plan\s+only)\b/i],
    summary: 'Design a sequenced multi-phase plan with clear exit gates.',
    phasePrinciples: { intake: ['outcome-oriented-execution', 'sequence-verifiable-units'] },
  },
  {
    name: 'visual-parity',
    patterns: [/\b(visual\s+parity|pixel[\s-]exact|match\s+(the\s+)?(figma|mock|design))\b/i],
    summary: 'Achieve pixel-accurate UI equivalence against a reference mock.',
    phasePrinciples: { intake: ['experience-first', 'prove-it-works'] },
  },
  {
    name: 'trace-forensics',
    patterns: [/\b(trace\s+forensics|cpuprofile|heap\s+snapshot|spindump|flamegraph)\b/i],
    summary: 'Diagnose a captured profiling artifact and map hotspots to source lines.',
    phasePrinciples: { intake: ['explain-the-number', 'fix-root-causes'] },
  },
  {
    name: 'runtime-forensics',
    patterns: [/\b(runtime\s+forensics|idle[\s-]cpu\s+spin|live\s+instrumentation)\b/i],
    summary: 'Diagnose a live runtime symptom using targeted instrumentation.',
    phasePrinciples: { intake: ['fix-root-causes', 'prove-it-works'] },
  },
  {
    name: 'authoring-a-skill',
    patterns: [/\b(author(ing)?\s+a?\s*(new\s+)?skill|write\s+a?\s*skill\.md|edit\s+skill\.md)\b/i],
    summary: 'Create or update a concise, script-backed SKILL.md validated by `kstack skill-ci`.',
    phasePrinciples: { intake: ['encode-lessons-in-structure', 'minimize-reader-load'] },
  },
  {
    name: 'hillclimb',
    patterns: [/\b(hillclimb|optimize\s+metric|iterative\s+improvement|beat\s+baseline)\b/i],
    summary: 'Scientific loop improving one metric against a target with one commit per win.',
    phasePrinciples: { intake: ['explain-the-number', 'sequence-verifiable-units'] },
  },
  {
    name: 'eval',
    patterns: [/\b(run\s+an?\s+eval|eval\s+on|evaluate\s+prompt|skill\s+eval|trigger\s+eval)\b/i],
    summary: 'Test whether a skill, prompt, or structural change improves agent behavior.',
    phasePrinciples: { intake: ['explain-the-number', 'prove-it-works'] },
  },
  {
    name: 'autonomous-run',
    patterns: [/\b(run\s+until\s+done|autonomous(ly)?|\/loop\s+until|don'?t\s+stop)\b/i],
    summary: 'Drive a long task to completion with checkpointed verifiable units.',
    phasePrinciples: { intake: ['never-block-on-the-human', 'sequence-verifiable-units'] },
  },
  {
    name: 'alignment',
    patterns: [/\b(interview\s+me|align|requirements|spec\s+together|clarify\s+scope)\b/i],
    summary: 'Align on requirements and constraints before planning or building.',
    phasePrinciples: { intake: ['attack-the-premise', 'experience-first'] },
  },
  {
    name: 'code-review',
    patterns: [/\b(code\s+review|review\s+(this\s+)?(pr|diff|branch|changes)|look\s+over\s+this\s+diff)\b/i],
    summary: 'Review a PR, branch, or diff for correctness, root causes, and simplicity.',
    phasePrinciples: { intake: ['minimize-reader-load', 'fix-root-causes'] },
  },
  {
    name: 'perf-issue',
    patterns: [/\b(perf|performance|slow|latency|bottleneck|memory\s+leak|cpu\s+spike|fps|throughput)\b/i],
    summary: 'Measure baseline, profile bottleneck, optimize, and explain the number.',
    phasePrinciples: { intake: ['explain-the-number', 'prove-it-works'] },
  },
  {
    name: 'bug-fix',
    patterns: [/\b(bug|fix|broken|crash|error|exception|fail(ing|s|ed)?|regression|not\s+working|logged\s+out|500|404)\b/i],
    summary: 'Reproduce on real surface, confirm root cause, apply minimal fix, prove it works.',
    phasePrinciples: { intake: ['fix-root-causes', 'attack-the-premise'] },
  },
  {
    name: 'refactoring',
    patterns: [/\b(refactor|clean\s*up|simplify|extract|inline|dedupe|deduplicate|reorganize|split\s+module)\b/i],
    summary: 'Behavior-preserving structural improvement biased toward deletion.',
    phasePrinciples: { intake: ['subtract-before-you-add', 'laziness-protocol'] },
  },
  {
    name: 'prototype',
    patterns: [/\b(prototype|mock\s+it\s+up|throwaway|spike|proof\s+of\s+concept|poc|sketch\s+to\s+decide)\b/i],
    summary: 'Cheap throwaway experiment to settle a design or UX fork empirically.',
    phasePrinciples: { intake: ['exhaust-the-design-space', 'experience-first'] },
  },
  {
    name: 'research',
    patterns: [/\b(research|compare\s+libraries|check\s+support|investigate\s+external|benchmark\s+options)\b/i],
    summary: 'Gather primary-source external or dependency evidence for a decision.',
    phasePrinciples: { intake: ['foundational-thinking', 'guard-the-context-window'] },
  },
  {
    name: 'shipping',
    patterns: [/\b(ship|land\s+(the\s+)?(green\s+)?(pr|stack)|merge\s+pr|publish\s+release)\b/i],
    summary: 'Verify green state, clean diff/prose, and land cleanly.',
    phasePrinciples: { intake: ['prove-it-works', 'sequence-verifiable-units'] },
  },
  {
    name: 'session-pickup',
    patterns: [/\b(resume|pick\s+up|continue\s+from|take\s+over\s+branch|session\s+pickup)\b/i],
    summary: 'Resume in-flight work from `.kstack/state.json` or git state.',
    phasePrinciples: { intake: ['guard-the-context-window', 'prove-it-works'] },
  },
  {
    name: 'investigation',
    patterns: [/\b(how\s+does|why\s+(was|is|does)|explain|trace|investigate|read[\s-]only|audit|understand)\b/i],
    summary: 'Read-only codebase/history investigation backed by concrete file evidence.',
    phasePrinciples: { intake: ['guard-the-context-window', 'foundational-thinking'] },
  },
  {
    name: 'feature',
    patterns: [/\b(add|build|create|implement|support|feature|endpoint|widget|command|integrate)\b/i],
    summary: 'Build new behavior from a named data shape with verifiable units.',
    phasePrinciples: { intake: ['redesign-from-first-principles', 'model-the-domain'] },
  },
];

const READ_ONLY_PLAYBOOKS = new Set([
  'investigation', 'code-review', 'research', 'alignment', 'multi-phase-plan',
]);
const NO_INIT_PLAYBOOKS = new Set([
  ...READ_ONLY_PLAYBOOKS, 'pause-safely', 'session-pickup',
]);

export function extractPlaybookSteps(playbookPath) {
  if (!existsSync(playbookPath)) return [];
  const text = readFileSync(playbookPath, 'utf8');
  const steps = [];
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*(\d+)\.\s+\*\*([^*]+)\*\*\s*(.*)$/);
    if (match) {
      steps.push({
        number: Number(match[1]),
        title: match[2].replace(/\.$/, '').trim(),
        detail: match[3].trim(),
        status: 'pending',
        evidence: '',
      });
    } else if (steps.length > 0 && /^\s{2,}\S/.test(line)) {
      const prev = steps[steps.length - 1];
      prev.detail = prev.detail ? `${prev.detail} ${line.trim()}` : line.trim();
    }
  }
  return steps;
}

export function routeTask(goal, options = {}) {
  const root = getKstackRoot();
  const playbooksDir = join(root, 'skills', 'kstack-mode', 'playbooks');

  const intent = options.playbook || selectIntent(goal, activeText(goal), PLAYBOOK_RULES);
  const matched = PLAYBOOK_RULES.find((rule) => rule.name === (intent || 'alignment'));
  if (!matched) throw new Error('Unknown playbook: ' + intent);

  const triage = evaluateTriage(goal, {
    files: options.files,
    tier: options.tier,
    readOnly: READ_ONLY_PLAYBOOKS.has(matched.name),
  });

  const playbookPath = join(playbooksDir, `${matched.name}.md`);
  const steps = extractPlaybookSteps(playbookPath);

  return {
    goal,
    triage,
    playbook: matched.name,
    resolution: options.playbook ? 'explicit' : intent ? 'matched' : 'clarification-required',
    summary: matched.summary,
    playbookPath,
    intakePrinciples: matched.phasePrinciples.intake,
    steps,
  };
}

export function runRouteCli(argv) {
  const { flags, positional } = parseFlags(argv, 'route');
  const goal = positional.join(' ').trim();
  if (!goal && !flags.playbook) {
    console.error('Usage: kstack route "<goal>" [--playbook <name>] [--files N] [--tier 0|1|2] [--init] [--json]');
    return 2;
  }

  let result;
  try {
    result = routeTask(goal || `Run ${flags.playbook}`, {
      playbook: flags.playbook,
      files: flags.files,
      tier: flags.tier,
    });
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return 2;
  }

  let stateInitialized = false;
  let stateSkipReason = null;
  if (flags.init) {
    if (result.resolution === 'clarification-required') {
      stateSkipReason = 'clarification-required';
    } else if (NO_INIT_PLAYBOOKS.has(result.playbook)) {
      stateSkipReason = 'read-only-or-session-playbook';
    } else {
      try {
        initState({
          goal: result.goal,
          playbook: result.playbook,
          tier: result.triage.tier,
          steps: result.steps,
          cwd: process.cwd(),
        });
        stateInitialized = true;
      } catch (err) {
        if (/Active unfinished state/.test(err.message)) {
          stateSkipReason = 'active-state-exists';
        } else {
          console.error(`Error: ${err.message}`);
          return 1;
        }
      }
    }
  }

  if (flags.json) {
    const payload = flags.init ? { ...result, stateInitialized, stateSkipReason } : result;
    console.log(JSON.stringify(payload, null, 2));
    return 0;
  }

  console.log(`Playbook: ${result.playbook} (Tier ${result.triage.tier} — ${result.triage.label})`);
  console.log(`Reason:   ${result.triage.reason}`);
  console.log(`Summary:  ${result.summary}`);
  console.log(`File:     ${result.playbookPath}`);
  console.log(`Intake principles: ${result.intakePrinciples.join(', ')}`);
  if (result.resolution === 'clarification-required') console.log('Clarify the requested action before proceeding.');
  else if (READ_ONLY_PLAYBOOKS.has(result.playbook)) {
    console.log('Read-only task: inspect directly with non-mutating checks; no state or file edits.');
    if (result.steps.length > 0) {
      console.log('Steps:');
      for (const s of result.steps) {
        console.log(`  ${s.number}. [ ] ${s.title}${s.detail ? ` — ${s.detail}` : ''}`);
      }
    }
  } else if (result.triage.tier === 0) {
    console.log('Fast path active: Tier 0 skips full playbook ceremony. Edit + run 1 targeted check.');
  } else if (result.steps.length > 0) {
    console.log('Steps:');
    for (const s of result.steps) {
      console.log(`  ${s.number}. [ ] ${s.title}${s.detail ? ` — ${s.detail}` : ''}`);
    }
  }
  if (flags.init) {
    console.log(
      stateInitialized
        ? 'State initialized at .kstack/state.json'
        : `State not initialized (${stateSkipReason}).`
    );
  }
  return 0;
}
