import { mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

function removeOwner(dir, owner) {
  try {
    unlinkSync(join(dir, owner));
    rmdirSync(dir);
  } catch (error) {
    // Another waiter may already have removed this owner or installed a new one.
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
  }
}

function recover(lock) {
  let owners;
  try {
    owners = readdirSync(lock);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (owners.length !== 1 || !/^\d+-[\da-f-]+$/.test(owners[0])) return;
  try {
    process.kill(Number(owners[0].split('-')[0]), 0);
  } catch (error) {
    if (error.code === 'ESRCH') removeOwner(lock, owners[0]);
  }
}

// Publish a nonempty directory in one rename. Only its unique owner can release it.
export function withLock(path, action) {
  mkdirSync(dirname(path), { recursive: true });
  const owner = process.pid + '-' + randomUUID();
  const lock = path + '.lock';
  const tmp = lock + '.' + owner;
  const deadline = Date.now() + 5000;
  mkdirSync(tmp, { mode: 0o700 });
  try {
    writeFileSync(join(tmp, owner), '');
    for (;;) {
      try {
        renameSync(tmp, lock);
        break;
      } catch (error) {
        if (!['ENOTEMPTY', 'EEXIST', 'EPERM'].includes(error.code)) throw error;
        if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + lock);
        recover(lock);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    throw error;
  }
  try {
    return action();
  } finally {
    removeOwner(lock, owner);
  }
}

export function replaceJson(path, value) {
  const updated = { ...value, updatedAt: new Date().toISOString() };
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, JSON.stringify(updated, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(tmp, path);
    return updated;
  } finally {
    rmSync(tmp, { force: true });
  }
}
