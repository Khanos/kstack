import { withLock, replaceJson } from './persistence.mjs';
import { existsSync, readFileSync, rmSync } from 'node:fs';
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
  return validateQueue(JSON.parse(readFileSync(path, 'utf8')));
}

function dependencies(value) {
  if (value === 'none') return [];
  const ids = Array.isArray(value) ? value : String(value).split(',');
  return [...new Set(ids.map((id) => String(id).trim().toUpperCase()))];
}

function validateQueue(q) {
  if (!['stack', 'full'].includes(q.mode)) throw new Error('Expected queue mode stack or full');
  const items = new Map(q.items.map((item) => [item.id, item]));
  if (items.size !== q.items.length) throw new Error('Duplicate queue ID');
  const visited = new Set();
  const active = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    if (active.has(id)) throw new Error('Dependency cycle at ' + id);
    const item = items.get(id);
    if (!item) throw new Error('Unknown prerequisite ' + id);
    active.add(id);
    item.dependsOn = dependencies(item.dependsOn ?? []);
    for (const dep of item.dependsOn) visit(dep);
    active.delete(id);
    visited.add(id);
  }
  for (const id of items.keys()) visit(id);
  return q;
}

export function readyItems(q) {
  const done = new Set(q.items.filter((item) => item.status === 'merged' ||
    (q.mode === 'stack' && item.status === 'verified')).map((item) => item.id));
  return q.items.filter((item) => item.status === 'pending' && (item.dependsOn ?? []).every((id) => done.has(id)));
}

export function writeQueue(queue, cwd = process.cwd()) {
  return withLock(getQueuePath(cwd), () => replaceJson(getQueuePath(cwd), validateQueue(queue)));
}

export function addQueueItem({ title, playbook = 'feature', branch = '', mode = null, dependsOn = [] }, cwd = process.cwd()) {
  return withLock(getQueuePath(cwd), () => {
    const q = readQueue(cwd);
    if (mode) q.mode = mode;
    const id = `Q${q.items.length + 1}`;
    const item = {
      id,
      title,
      dependsOn,
      playbook,
      branch,
      status: 'pending',
      prUrl: '',
      evidence: '',
      updatedAt: new Date().toISOString(),
    };
    q.items.push(item);
    return { queue: replaceJson(getQueuePath(cwd), validateQueue(q)), item };
  });
}

export function updateQueueItem(id, patch, cwd = process.cwd()) {
  return withLock(getQueuePath(cwd), () => {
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
    if (patch.dependsOn !== undefined) item.dependsOn = patch.dependsOn;
    item.updatedAt = new Date().toISOString();
    return { queue: replaceJson(getQueuePath(cwd), validateQueue(q)), item };
  });
}

export function formatQueue(q) {
  if (q.items.length === 0) return 'kstack queue: empty.';
  const counts = VALID_STATUSES.map((s) => `${s}=${q.items.filter((i) => i.status === s).length}`).join(' ');
  const lines = [`kstack queue | mode=${q.mode} | ${counts}`];
  for (const i of q.items) {
    const extra = [i.dependsOn?.length && 'requires=' + i.dependsOn.join(','),
      i.branch && `branch=${i.branch}`, i.prUrl && `pr=${i.prUrl}`, i.evidence && `[${i.evidence}]`]
      .filter(Boolean)
      .join(' ');
    lines.push(`  ${i.id} [${i.status.padEnd(11)}] (${i.playbook}) ${i.title}${extra ? ` — ${extra}` : ''}`);
  }
  return lines.join('\n');
}

export function runQueueCli(argv) {
  const { flags, positional: [sub, ...positional] } = parseFlags(argv, 'queue');
  const cwd = process.cwd();

  try {
    if (flags['depends-on'] && !['add', 'update'].includes(sub)) {
      console.error('--depends-on applies to add or update');
      return 2;
    }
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
        { title, dependsOn: flags['depends-on'], playbook: flags.playbook || 'feature', branch: flags.branch || '', mode: flags.mode || null },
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
          dependsOn: flags['depends-on'],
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

    if (sub === 'ready') {
      const q = readQueue(cwd);
      const items = readyItems(q);
      const text = items.length ? formatQueue({ ...q, items }) : 'No ready queue items.';
      console.log(flags.json ? JSON.stringify(items, null, 2) : text);
      return 0;
    }

    if (sub === 'next') {
      const q = readQueue(cwd);
      const next = q.items.find((i) => i.status === 'in_progress') || readyItems(q)[0] || null;
      if (flags.json) {
        console.log(JSON.stringify(next, null, 2));
      } else {
        console.log(next ? `${next.id} [${next.status}] (${next.playbook}) ${next.title}` : 'No ready or in-progress queue items.');
      }
      return 0;
    }

    if (sub === 'reset') {
      const p = getQueuePath(cwd);
      withLock(p, () => rmSync(p, { force: true }));
      console.log('Cleared .kstack/queue.json.');
      return 0;
    }

    console.error(`Unknown queue subcommand "${sub}". Use: show, add, update, ready, next, reset`);
    return 2;
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return 1;
  }
}
