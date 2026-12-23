import { withLock, replaceJson } from './persistence.mjs';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { getGitContext, getKstackRoot, parseFlags } from './cli-utils.mjs';
import { extractPlaybookSteps } from './route.mjs';

const STATE_DIR = '.kstack';
const STATE_FILE = 'state.json';

export function getStatePath(cwd = process.cwd()) {
  return join(cwd, STATE_DIR, STATE_FILE);
}

export function readState(cwd = process.cwd()) {
  const path = getStatePath(cwd);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeState(state, cwd = process.cwd()) {
  return withLock(getStatePath(cwd), () => replaceJson(getStatePath(cwd), state));
}

function hasUnfinishedWork(state) {
  if (!state) return false;
  if (state.paused) return true;
  return Array.isArray(state.steps) && state.steps.some((s) => s.status === 'pending' || s.status === 'in_progress');
}

export function initState({ goal, playbook, tier = 1, steps = null, force = false, cwd = process.cwd() }) {
  return withLock(getStatePath(cwd), () => {
    const existing = readState(cwd);
    if (!force && hasUnfinishedWork(existing)) {
      throw new Error(
        `Active unfinished state exists for "${existing.playbook}" in .kstack/state.json. Run \`kstack state show\` to resume or \`kstack state reset\` first.`
      );
    }
    const git = getGitContext(cwd);
    const resolvedSteps =
      steps && steps.length > 0
        ? steps
        : extractPlaybookSteps(join(getKstackRoot(), 'skills', 'kstack-mode', 'playbooks', `${playbook}.md`));

    const state = {
      version: 1,
      goal,
      playbook,
      tier,
      branch: git.branch,
      startCommit: git.commit,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      steps: resolvedSteps,
      notes: [],
    };
    return replaceJson(getStatePath(cwd), state);
  });
}

export function updateStep(stepNumber, status, evidence = '', cwd = process.cwd()) {
  return withLock(getStatePath(cwd), () => {
    const valid = ['pending', 'in_progress', 'done', 'skipped'];
    if (!valid.includes(status)) {
      throw new Error(`Invalid status "${status}". Use: ${valid.join(', ')}`);
    }
    const state = readState(cwd);
    if (!state) {
      throw new Error('No active .kstack/state.json. Run `kstack route --init "<goal>"` first.');
    }
    const step = state.steps.find((s) => s.number === Number(stepNumber));
    if (!step) {
      throw new Error(`Step ${stepNumber} not found in playbook "${state.playbook}".`);
    }
    const changed = step.status !== status;
    step.status = status;
    if (evidence) step.evidence = evidence.trim();
    else if (changed) step.evidence = '';
    return replaceJson(getStatePath(cwd), state);
  });
}

export function addNote(text, cwd = process.cwd()) {
  return withLock(getStatePath(cwd), () => {
    const state = readState(cwd);
    if (!state) {
      throw new Error('No active .kstack/state.json.');
    }
    state.notes.push({ at: new Date().toISOString(), text });
    return replaceJson(getStatePath(cwd), state);
  });
}

export function pauseState({ reason = 'Paused by operator', next = '', cwd = process.cwd() }) {
  return withLock(getStatePath(cwd), () => {
    const git = getGitContext(cwd);
    const existing = readState(cwd) || {
      version: 1,
      goal: 'Paused session',
      playbook: 'pause-safely',
      tier: 1,
      branch: git.branch,
      startCommit: git.commit,
      createdAt: new Date().toISOString(),
      steps: [],
      notes: [],
    };
    existing.paused = {
      at: new Date().toISOString(),
      reason,
      next,
      branch: git.branch,
      commit: git.commit,
      dirtyCount: git.dirtyCount,
    };
    return replaceJson(getStatePath(cwd), existing);
  });
}

export function resetState(cwd = process.cwd()) {
  return withLock(getStatePath(cwd), () => {
    const path = getStatePath(cwd);
    if (existsSync(path)) {
      rmSync(path);
      return true;
    }
    return false;
  });
}

export function formatCompactState(state) {
  const icons = { pending: ' ', in_progress: '>', done: 'x', skipped: '-' };
  const lines = [
    `kstack | playbook=${state.playbook} | tier=${state.tier} | start=${state.startCommit} (${state.branch})`,
    `goal: ${state.goal}`,
    'steps:',
  ];
  for (const s of state.steps) {
    const ev = s.evidence ? ` [${s.evidence}]` : '';
    lines.push(`  ${s.number}. [${icons[s.status] || ' '}] ${s.title}${ev}`);
  }
  if (state.paused) {
    lines.push(
      `paused: ${state.paused.reason} @ ${state.paused.commit} (dirty=${state.paused.dirtyCount})${state.paused.next ? ` | next: ${state.paused.next}` : ''}`
    );
  }
  if (state.notes.length > 0) {
    lines.push('notes:');
    for (const n of state.notes.slice(-5)) {
      lines.push(`  - ${n.text}`);
    }
  }
  return lines.join('\n');
}

export function runStateCli(argv) {
  const { flags, positional: [sub, ...positional] } = parseFlags(argv, 'state');
  const cwd = process.cwd();

  try {
    if (!sub || sub === 'show') {
      const state = readState(cwd);
      if (!state) {
        console.log('No active kstack state (.kstack/state.json).');
        return 0;
      }
      if (flags.json) {
        console.log(JSON.stringify(state, null, 2));
      } else {
        console.log(formatCompactState(state));
      }
      return 0;
    }

    if (sub === 'init') {
      const playbook = flags.playbook || 'feature';
      const goal = flags.goal || positional.join(' ').trim();
      if (!goal) {
        console.error('Usage: kstack state init --playbook <name> --goal "<goal>" [--tier 0|1|2]');
        return 2;
      }
      const state = initState({ goal, playbook, tier: Number(flags.tier ?? 1), cwd });
      console.log(flags.json ? JSON.stringify(state, null, 2) : formatCompactState(state));
      return 0;
    }

    if (sub === 'step') {
      const [num, status] = positional;
      if (!num || !status) {
        console.error('Usage: kstack state step <number> <pending|in_progress|done|skipped> [--evidence "<proof>"]');
        return 2;
      }
      const state = updateStep(num, status, flags.evidence || '', cwd);
      console.log(flags.json ? JSON.stringify(state, null, 2) : formatCompactState(state));
      return 0;
    }

    if (sub === 'note') {
      const text = positional.join(' ').trim();
      if (!text) {
        console.error('Usage: kstack state note "<note>"');
        return 2;
      }
      const state = addNote(text, cwd);
      console.log(flags.json ? JSON.stringify(state, null, 2) : `Recorded note (${state.notes.length} total).`);
      return 0;
    }

    if (sub === 'pause') {
      const reason = flags.reason || positional.join(' ').trim() || 'Paused cleanly';
      const state = pauseState({ reason, next: flags.next || '', cwd });
      console.log(flags.json ? JSON.stringify(state, null, 2) : formatCompactState(state));
      return 0;
    }

    if (sub === 'reset') {
      const removed = resetState(cwd);
      console.log(removed ? 'Cleared .kstack/state.json.' : 'No state file to clear.');
      return 0;
    }

    console.error(`Unknown state subcommand "${sub}". Use: show, init, step, note, pause, reset`);
    return 2;
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return 1;
  }
}
