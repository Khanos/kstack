// Shared hunk-level git diff parser (ported from smixs/code-quality, MIT).
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runGit } from './cli-utils.mjs';

export const WHOLE = -1;
const MAX_BYTES = 2_000_000;

function freshDiff() {
  return { touched: new Set(), added: new Map(), removed: new Map(), hunks: [], deleted: false };
}

function getEntry(changes, file) {
  if (!changes.has(file)) changes.set(file, freshDiff());
  return changes.get(file);
}

function emptyTree(cwd) {
  const res = runGit(['hash-object', '-t', 'tree', '/dev/null'], cwd);
  return res.ok ? res.stdout.trim() : '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
}

export function headOrEmpty(cwd = process.cwd()) {
  const res = runGit(['rev-parse', '--verify', '-q', 'HEAD'], cwd);
  return res.ok && res.stdout.trim() ? res.stdout.trim() : emptyTree(cwd);
}

export function parseDiff(text, changes = new Map()) {
  const st = { cur: null, hunk: null, oldFile: '', oldLine: 0, newLine: 0 };
  for (const line of String(text || '').split('\n')) {
    if (line.startsWith('diff --git ')) {
      st.cur = null;
      st.hunk = null;
      st.oldFile = '';
    } else if (line.startsWith('--- ')) {
      st.oldFile = line.startsWith('--- a/') ? line.slice(6) : '';
    } else if (line.startsWith('+++ ')) {
      const file = line.startsWith('+++ b/') ? line.slice(6) : line === '+++ /dev/null' ? st.oldFile : '';
      if (!file) continue;
      st.cur = getEntry(changes, file);
      st.hunk = null;
      if (line === '+++ /dev/null') st.cur.deleted = true;
    } else if (st.cur) {
      if (line.startsWith('@@')) {
        const hit = /@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (!hit) continue;
        st.oldLine = Number(hit[1]);
        st.newLine = Number(hit[3]);
        st.hunk = { oldStart: st.oldLine, newStart: st.newLine, added: new Map(), removed: new Map() };
        st.cur.hunks.push(st.hunk);
        if (hit[4] === '0') {
          st.cur.touched.add(st.newLine);
          st.cur.touched.add(st.newLine + 1);
        }
      } else if (st.hunk) {
        if (line.startsWith('+')) {
          const content = line.slice(1);
          st.cur.touched.add(st.newLine);
          st.cur.added.set(st.newLine, content);
          st.hunk.added.set(st.newLine, content);
          st.newLine++;
        } else if (line.startsWith('-')) {
          const content = line.slice(1);
          st.cur.removed.set(st.oldLine, content);
          st.hunk.removed.set(st.oldLine, content);
          st.oldLine++;
        } else if (line.startsWith(' ')) {
          st.oldLine++;
          st.newLine++;
        }
      }
    }
  }
  return changes;
}

function addWholeFile(changes, cwd, file) {
  const full = join(cwd, file);
  if (!existsSync(full)) return;
  let stat;
  try {
    stat = statSync(full);
  } catch {
    return;
  }
  if (!stat.isFile() || stat.size > MAX_BYTES) return;
  const entry = getEntry(changes, file);
  entry.touched.add(WHOLE);
  const hunk = { oldStart: 0, newStart: 1, added: new Map(), removed: new Map() };
  const lines = readFileSync(full, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    entry.added.set(i + 1, lines[i]);
    hunk.added.set(i + 1, lines[i]);
  }
  entry.hunks.push(hunk);
}

export function collectChanges({ cwd = process.cwd(), staged = false, base = null, includeUntracked = true } = {}) {
  const diffBase = ['-c', 'core.quotePath=false', 'diff', '-U0', '--relative', '--no-color', '--no-ext-diff'];
  let args;
  if (staged) {
    args = [...diffBase, '--cached', headOrEmpty(cwd), '--', '.'];
  } else if (base) {
    args = [...diffBase, base, '--', '.'];
  } else {
    args = [...diffBase, headOrEmpty(cwd), '--', '.'];
  }
  const res = runGit(args, cwd, { raw: true });
  const changes = parseDiff(res.ok ? res.stdout : '');
  if (!staged && includeUntracked) {
    const untracked = runGit(['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard'], cwd);
    if (untracked.ok && untracked.stdout) {
      for (const file of untracked.stdout.split('\n').map((s) => s.trim()).filter(Boolean)) {
        addWholeFile(changes, cwd, file);
      }
    }
  }
  return changes;
}

export function deletedOrRenamedFiles({ cwd = process.cwd(), staged = false, base = null } = {}) {
  const args = ['-c', 'core.quotePath=false', 'diff', '--name-status', '--diff-filter=DR'];
  if (staged) args.push('--cached', headOrEmpty(cwd));
  else if (base) args.push(base);
  else args.push(headOrEmpty(cwd));
  const res = runGit(args, cwd);
  if (!res.ok || !res.stdout) return [];
  return res.stdout
    .split('\n')
    .map((line) => line.split('\t')[1]?.trim())
    .filter(Boolean);
}

export function isTouched(fileDiff, from, to) {
  if (!fileDiff) return false;
  if (fileDiff.touched.has(WHOLE)) return true;
  for (let l = from; l <= to; l++) {
    if (fileDiff.touched.has(l)) return true;
  }
  return false;
}

export function addedLines(changes, predicate = () => true) {
  const out = [];
  for (const [file, diff] of changes) {
    if (!predicate(file, diff)) continue;
    for (const [line, text] of diff.added) {
      out.push({ file, line, text });
    }
  }
  return out;
}
