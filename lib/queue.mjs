import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFlags } from './cli-utils.mjs';

const QUEUE_FILE = join('.kstack', 'queue.json');
const VALID_STATUSES = ['pending', 'in_progress', 'verified', 'merged', 'blocked'];

export function getQueuePath(cwd = process.cwd()) {
  return join(cwd, QUEUE_FILE);
}

export function readQueue(cwd = process.cwd()) {
  const path = getQueuePath(cwd);
  if (!existsSync(path)) return { version: 1, mode: 'stack', items: [] };
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeQueue(queue, cwd = process.cwd()) {
  mkdirSync(join(cwd, '.kstack'), { recursive: true });
  const updated = { ...queue, updatedAt: new Date().toISOString() };
  writeFileSync(getQueuePath(cwd), JSON.stringify(updated, null, 2) + '\n', 'utf8');
  return updated;
}

export function addQueueItem({ title, playbook = 'feature', branch = '', mode = null }, cwd = process.cwd()) {
  const q = readQueue(cwd);
  if (mode) q.mode = mode;
  const id = `Q${q.items.length + 1}`;
  const item = {
    id,
    title,
    playbook,
    branch,
    status: 'pending',
    prUrl: '',
    evidence: '',
    updatedAt: new Date().toISOString(),
  };
  q.items.push(item);
  return { queue: writeQueue(q, cwd), item };
}

export function updateQueueItem(id, patch, cwd = process.cwd()) {
  const q = readQueue(cwd);
  const item = q.items.find((i) => i.id.toLowerCase() === String(id).toLowerCase());
  if (!item) throw new Error(`Queue item "${id}" not found.`);
  if (patch.status) {
    if (!VALID_STATUSES.includes(patch.status)) {
      throw new Error(`Invalid status "${patch.status}". Use: ${VALID_STATUSES.join(', ')}`);
    }
    item.status = patch.status;
  }
  if (patch.branch !== undefined) item.branch = patch.branch;
  if (patch.prUrl !== undefined) item.prUrl = patch.prUrl;
  if (patch.evidence !== undefined) item.evidence = patch.evidence;
  item.updatedAt = new Date().toISOString();
  return { queue: writeQueue(q, cwd), item };
}

export function formatQueue(q) {
  if (q.items.length === 0) return 'kstack queue: empty.';
  const counts = VALID_STATUSES.map((s) => `${s}=${q.items.filter((i) => i.status === s).length}`).join(' ');
  const lines = [`kstack queue | mode=${q.mode} | ${counts}`];
  for (const i of q.items) {
    const extra = [i.branch && `branch=${i.branch}`, i.prUrl && `pr=${i.prUrl}`, i.evidence && `[${i.evidence}]`]
      .filter(Boolean)
      .join(' ');
    lines.push(`  ${i.id} [${i.status.padEnd(11)}] (${i.playbook}) ${i.title}${extra ? ` — ${extra}` : ''}`);
  }
  return lines.join('\n');
}

export function runQueueCli(argv) {
  const [sub, ...rest] = argv;
  const { flags, positional } = parseFlags(rest);
  const cwd = process.cwd();

  try {
    if (!sub || sub === 'show') {
      const q = readQueue(cwd);
      console.log(flags.json ? JSON.stringify(q, null, 2) : formatQueue(q));
      return 0;
    }

    if (sub === 'add') {
      const title = positional.join(' ').trim();
      if (!title) {
        console.error('Usage: kstack queue add "<title>" [--playbook feature] [--branch name] [--mode full|stack]');
        return 2;
      }
      const { queue } = addQueueItem(
        { title, playbook: flags.playbook || 'feature', branch: flags.branch || '', mode: flags.mode || null },
        cwd
      );
      console.log(flags.json ? JSON.stringify(queue, null, 2) : formatQueue(queue));
      return 0;
    }

    if (sub === 'update') {
      const [id, status] = positional;
      if (!id) {
        console.error('Usage: kstack queue update <id> [status] [--branch b] [--pr url] [--evidence "..."]');
        return 2;
      }
      const { queue } = updateQueueItem(
        id,
        {
          status: status || flags.status,
          branch: flags.branch,
          prUrl: flags.pr,
          evidence: flags.evidence,
        },
        cwd
      );
      console.log(flags.json ? JSON.stringify(queue, null, 2) : formatQueue(queue));
      return 0;
    }

    if (sub === 'next') {
      const q = readQueue(cwd);
      const next = q.items.find((i) => i.status === 'pending' || i.status === 'in_progress') || null;
      if (flags.json) {
        console.log(JSON.stringify(next, null, 2));
      } else {
        console.log(next ? `${next.id} [${next.status}] (${next.playbook}) ${next.title}` : 'No pending queue items.');
      }
      return 0;
    }

    if (sub === 'reset') {
      const p = getQueuePath(cwd);
      if (existsSync(p)) rmSync(p);
      console.log('Cleared .kstack/queue.json.');
      return 0;
    }

    console.error(`Unknown queue subcommand "${sub}". Use: show, add, update, next, reset`);
    return 2;
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return 1;
  }
}
