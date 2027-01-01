import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { getKstackRoot } from '../lib/cli-utils.mjs';
import { emitEvent, readActiveWorkers, readEvents, writeActiveHeartbeat } from '../lib/events.mjs';
import { readQueue, getQueuePath } from '../lib/queue.mjs';
import { readState } from '../lib/state.mjs';
import { tools } from './tool-fixture.mjs';

for (const mode of ['stack', 'full']) {
  test('queue dependencies in ' + mode + ' mode and legacy v1 compatibility', (t) => {
    const { cli, cwd, write } = tools(t);
    const queue = (...args) => {
      const result = cli('queue', ...args, '--json');
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    queue('add', 'first', '--mode', mode);
    const legacy = readQueue(cwd);
    delete legacy.items[0].dependsOn;
    write('.kstack/queue.json', JSON.stringify(legacy));
    assert.deepEqual(queue('ready')[0].dependsOn, []);
    queue('add', 'second', '--depends-on=q1');
    queue('add', 'third', '--depends-on=Q1,Q2');
    queue('add', 'fourth');
    const ready = () => queue('ready').map((x) => x.id);
    assert.deepEqual(ready(), ['Q1', 'Q4']);
    queue('update', 'Q1', 'blocked');
    assert.equal(queue('next').id, 'Q4');
    queue('update', 'Q1', 'verified');
    assert.deepEqual(ready(), mode === 'stack' ? ['Q2', 'Q4'] : ['Q4']);
    queue('update', 'Q1', 'merged');
    queue('update', 'Q4', 'in_progress');
    assert.deepEqual(ready(), ['Q2']);
    assert.equal(queue('next').id, 'Q4');
    queue('update', 'Q2', 'merged');
    assert.deepEqual(ready(), ['Q3']);
    const before = readFileSync(getQueuePath(cwd));
    for (const id of ['Q1', 'Q3', 'Q99']) {
      assert.notEqual(cli('queue', 'update', 'Q1', '--depends-on', id).status, 0);
      assert.deepEqual(readFileSync(getQueuePath(cwd)), before);
    }
    queue('update', 'Q3', '--depends-on', 'none');
    assert.deepEqual(queue('show').items[2].dependsOn, []);
  });
}

test('simultaneous CLI writers preserve every note and queue item', async (t) => {
  const { cwd, cli } = tools(t);
  assert.equal(cli('state', 'init', 'parallel').status, 0);
  const run = (...args) => promisify(execFile)(process.execPath, [join(getKstackRoot(), 'bin/kstack.mjs'), ...args], { cwd });
  const ids = Array.from({ length: 10 }, (_, i) => String(i));
  await Promise.all(ids.flatMap((id) => [run('queue', 'add', id), run('state', 'note', id)]));
  assert.deepEqual(readState(cwd).notes.map((n) => n.text).sort(), ids);
  assert.deepEqual(readQueue(cwd).items.map((i) => i.title).sort(), ids);
});

test('interruption leaves last committed JSON intact and a dead writer can be recovered', (t) => {
  const { cwd, cli } = tools(t);
  assert.equal(cli('queue', 'add', 'kept').status, 0);
  const url = new URL('../lib/persistence.mjs', import.meta.url);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    'import { withLock } from "' + url.href + '";import {writeFileSync} from "node:fs";' +
    'withLock(".kstack/queue.json", () => { writeFileSync(".kstack/queue.json.partial.tmp", "{");process.exit(41) })'], { cwd });
  assert.equal(child.status, 41);
  assert.equal(readQueue(cwd).items[0].title, 'kept');
  assert.equal(cli('queue', 'add', 'recovered').status, 0);
  assert.equal(readQueue(cwd).items.length, 2);
});

test('events rotate cleanly, active workers distinguish live vs orphaned, and state step clears paused', (t) => {
  const { cwd, cli } = tools(t);
  for (let i = 0; i < 520; i++) {
    emitEvent(cwd, { runId: 'run_rot', action: 'verify', status: 'PASSED', evidence: `ok ${i}` });
  }
  const rotated = readEvents(cwd, { limit: 600 });
  assert.equal(rotated.length, 269, `expected 269 retained events after rotation, got ${rotated.length}`);

  writeActiveHeartbeat(cwd, 'live-worker', { pid: process.pid, action: 'verify', startedAt: new Date().toISOString() });
  writeActiveHeartbeat(cwd, 'dead-worker', { pid: 999999, action: 'verify', startedAt: new Date().toISOString() });
  const workers = readActiveWorkers(cwd);
  assert.equal(workers.find((w) => w.workerId === 'live-worker')?.state, 'LIVE');
  assert.equal(workers.find((w) => w.workerId === 'dead-worker')?.state, 'ORPHANED');

  assert.equal(cli('state', 'init', '--playbook', 'bug-fix', '--goal', 'Pause resume test').status, 0);
  assert.equal(cli('state', 'pause', '--reason', 'EOD', '--next', 'step 2').status, 0);
  assert.ok(readState(cwd).paused);
  assert.equal(cli('state', 'step', '2', 'in_progress').status, 0);
  assert.equal(readState(cwd).paused, undefined);

  const prog = cli('progress', '--tail', '5', '--json');
  assert.equal(prog.status, 0);
  assert.equal(JSON.parse(prog.stdout).active.length, 2);
});
