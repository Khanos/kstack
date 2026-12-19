import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getKstackRoot, parseFlags } from './cli-utils.mjs';
import { evaluateTriage } from './triage.mjs';
import { initState } from './state.mjs';

export const PLAYBOOK_RULES = [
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
    name: 'hillclimb',
    patterns: [/\b(hillclimb|optimize\s+metric|iterative\s+improvement|eval\s+score|beat\s+baseline)\b/i],
    summary: 'Scientific loop improving one metric against a target with one commit per win.',
    phasePrinciples: { intake: ['explain-the-number', 'sequence-verifiable-units'] },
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
    patterns: [/\b(ship|land\s+(pr|stack)|merge\s+pr|open\s+a?\s*pr|publish\s+release|create\s+pr)\b/i],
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
    }
  }
  return steps;
}

export function routeTask(goal, options = {}) {
  const root = getKstackRoot();
  const playbooksDir = join(root, 'skills', 'kstack-mode', 'playbooks');
  const triage = evaluateTriage(goal, { files: options.files, tier: options.tier });

  let matched = null;
  if (options.playbook) {
    matched = PLAYBOOK_RULES.find((r) => r.name === options.playbook);
    if (!matched) {
      throw new Error(`Unknown playbook "${options.playbook}". Available: ${PLAYBOOK_RULES.map((r) => r.name).join(', ')}`);
    }
  } else {
    for (const rule of PLAYBOOK_RULES) {
      if (rule.patterns.some((re) => re.test(goal))) {
        matched = rule;
        break;
      }
    }
    if (!matched) {
      matched = PLAYBOOK_RULES.find((r) => r.name === 'feature');
    }
  }

  const playbookPath = join(playbooksDir, `${matched.name}.md`);
  const steps = extractPlaybookSteps(playbookPath);

  return {
    goal,
    triage,
    playbook: matched.name,
    summary: matched.summary,
    playbookPath,
    intakePrinciples: matched.phasePrinciples.intake,
    steps,
  };
}

export function runRouteCli(argv) {
  const { flags, positional } = parseFlags(argv);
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

  if (flags.init) {
    initState({
      goal: result.goal,
      playbook: result.playbook,
      tier: result.triage.tier,
      steps: result.steps,
      cwd: process.cwd(),
    });
  }

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  console.log(`Playbook: ${result.playbook} (Tier ${result.triage.tier} — ${result.triage.label})`);
  console.log(`Summary:  ${result.summary}`);
  console.log(`File:     ${result.playbookPath}`);
  console.log(`Intake principles: ${result.intakePrinciples.join(', ')}`);
  if (result.triage.tier === 0) {
    console.log('Fast path active: Tier 0 skips full playbook ceremony. Edit + run `kstack verify`.');
  } else if (result.steps.length > 0) {
    console.log('Steps:');
    for (const s of result.steps) {
      console.log(`  ${s.number}. [ ] ${s.title}${s.detail ? ` — ${s.detail}` : ''}`);
    }
  }
  if (flags.init) {
    console.log('State initialized at .kstack/state.json');
  }
  return 0;
}
