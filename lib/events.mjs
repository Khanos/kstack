import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, relative } from 'node:path';
import { parseFlags } from './cli-utils.mjs';
import { replaceJson, withLock } from './persistence.mjs';
import { redactSensitiveText } from './redact.mjs';

const KSTACK_DIR = '.kstack';
const EVENTS_FILE = 'events.jsonl';
const ACTIVE_DIR = 'active';
const LOGS_DIR = 'logs';
const MAX_EVENT_LINES = 500;
const KEEP_EVENT_LINES = 250;
const MAX_EVENT_BYTES = 512 * 1024;
const MAX_LOGS = 20;
const MAX_TOTAL_LOG_BYTES = 10 * 1024 * 1024;
const HEARTBEAT_STALE_MS = 15_000;

export function getEventsPath(cwd = process.cwd()) {
  return join(cwd, KSTACK_DIR, EVENTS_FILE);
}

export function getActiveDir(cwd = process.cwd()) {
  return join(cwd, KSTACK_DIR, ACTIVE_DIR);
}

export function getLogsDir(cwd = process.cwd()) {
  return join(cwd, KSTACK_DIR, LOGS_DIR);
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function sanitizeValue(value) {
  if (typeof value === 'string') return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = sanitizeValue(v);
    return out;
  }
  return value;
}

function rotateEventsIfNeeded(eventsPath) {
  if (!existsSync(eventsPath)) return;
  const stat = statSync(eventsPath);
  const raw = readFileSync(eventsPath, 'utf8');
  const lines = raw.split('\n').filter(Boolean);
  if (lines.length <= MAX_EVENT_LINES && stat.size <= MAX_EVENT_BYTES) return;
  const kept = lines.slice(-KEEP_EVENT_LINES).join('\n') + '\n';
  const tmp = eventsPath + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, kept, { flag: 'wx', mode: 0o600 });
    renameSync(tmp, eventsPath);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function emitEvent(cwd, event, { noLog = false } = {}) {
  const normalized = sanitizeValue({
    v: 1,
    ts: event.ts || new Date().toISOString(),
    runId: event.runId || 'run_adhoc',
    stepId: event.stepId ?? (event.playbook && event.step ? `${event.playbook}:${event.step}` : null),
    playbook: event.playbook ?? null,
    step: event.step ?? null,
    totalSteps: event.totalSteps ?? null,
    stepTitle: event.stepTitle ?? null,
    role: event.role ?? 'Lead',
    workerId: event.workerId ?? 'lead',
    action: event.action ?? 'step',
    command: event.command ?? null,
    status: event.status ?? 'INFO',
    attempt: event.attempt ?? 1,
    live: Boolean(event.live),
    pid: event.pid ?? process.pid,
    elapsedMs: event.elapsedMs ?? 0,
    exitCode: event.exitCode ?? null,
    evidence: event.evidence ?? null,
    logRef: event.logRef ?? null,
    next: event.next ?? null,
  });

  if (noLog || process.env.KSTACK_READ_ONLY === '1') return normalized;
  const eventsPath = getEventsPath(cwd);
  try {
    withLock(eventsPath, () => {
      mkdirSync(join(cwd, KSTACK_DIR), { recursive: true });
      appendFileSync(eventsPath, JSON.stringify(normalized) + '\n', { mode: 0o600 });
      rotateEventsIfNeeded(eventsPath);
    });
  } catch {
    // Best-effort event logging must never mask real command exit codes
  }
  return normalized;
}

export function readEvents(cwd = process.cwd(), { limit = 50 } = {}) {
  const eventsPath = getEventsPath(cwd);
  if (!existsSync(eventsPath)) return [];
  try {
    const lines = readFileSync(eventsPath, 'utf8').split('\n').filter(Boolean);
    const slice = lines.slice(-Math.max(1, limit));
    const events = [];
    for (const line of slice) {
      try {
        events.push(JSON.parse(line));
      } catch {
        // skip corrupt line
      }
    }
    return events;
  } catch {
    return [];
  }
}

export function countPriorFailures(cwd, { runId, stepId, action }) {
  if (!runId || !action) return 0;
  const events = readEvents(cwd, { limit: 200 });
  let failures = 0;
  for (const e of events) {
    if (e.runId !== runId || e.action !== action) continue;
    if (stepId && e.stepId !== stepId) continue;
    if (e.status === 'FAILED' || e.status === 'TIMED_OUT') failures += 1;
    if (e.status === 'PASSED') failures = 0;
  }
  return failures;
}

function safeWorkerId(workerId) {
  return String(workerId || 'lead').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64) || 'lead';
}

export function writeActiveHeartbeat(cwd, workerId, payload, { noLog = false } = {}) {
  if (noLog || process.env.KSTACK_READ_ONLY === '1') return;
  const dir = getActiveDir(cwd);
  const file = join(dir, `${safeWorkerId(workerId)}.json`);
  try {
    mkdirSync(dir, { recursive: true });
    replaceJson(file, sanitizeValue({
      workerId: safeWorkerId(workerId),
      ...payload,
      heartbeatAt: new Date().toISOString(),
    }));
  } catch {
    // non-fatal
  }
}

export function clearActiveHeartbeat(cwd, workerId) {
  const file = join(getActiveDir(cwd), `${safeWorkerId(workerId)}.json`);
  try {
    rmSync(file, { force: true });
  } catch {
    // non-fatal
  }
}

export function readActiveWorkers(cwd = process.cwd()) {
  const dir = getActiveDir(cwd);
  if (!existsSync(dir)) return [];
  const now = Date.now();
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return [];
  }
  for (const name of entries) {
    const file = join(dir, name);
    try {
      const rec = JSON.parse(readFileSync(file, 'utf8'));
      const alive = pidAlive(rec.pid);
      const beatMs = Date.parse(rec.heartbeatAt || rec.startedAt || '');
      const freshBeat = Number.isFinite(beatMs) && now - beatMs < HEARTBEAT_STALE_MS;
      const live = alive && (freshBeat || !Number.isFinite(beatMs));
      out.push({
        ...rec,
        alive,
        live,
        state: live ? 'LIVE' : alive ? 'STALLED' : 'ORPHANED',
        elapsedMs: Number.isFinite(Date.parse(rec.startedAt || '')) ? Math.max(0, now - Date.parse(rec.startedAt)) : 0,
      });
    } catch {
      // ignore corrupt heartbeat
    }
  }
  return out;
}

function truncateLogBytes(text, maxBytes) {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  const headBytes = Math.min(512 * 1024, Math.floor(maxBytes * 0.25));
  const tailBytes = maxBytes - headBytes;
  const omitted = buf.length - headBytes - tailBytes;
  const head = buf.subarray(0, headBytes).toString('utf8');
  const tail = buf.subarray(buf.length - tailBytes).toString('utf8');
  return `${head}\n... (${omitted} bytes omitted for bounded retention) ...\n${tail}`;
}

function pruneLogs(logsDir) {
  let items;
  try {
    items = readdirSync(logsDir)
      .filter((name) => name.endsWith('.log'))
      .map((name) => {
        const full = join(logsDir, name);
        const st = statSync(full);
        return { name, full, mtimeMs: st.mtimeMs, size: st.size };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  } catch {
    return;
  }
  let totalBytes = 0;
  for (let i = 0; i < items.length; i++) {
    totalBytes += items[i].size;
    if (i >= MAX_LOGS || totalBytes > MAX_TOTAL_LOG_BYTES) {
      rmSync(items[i].full, { force: true });
    }
  }
}

export function writeVerifyLog(cwd, { runId = 'run_adhoc', rawOutput = '', maxBytes = 2 * 1024 * 1024 } = {}) {
  const kstackDir = join(cwd, KSTACK_DIR);
  const logsDir = getLogsDir(cwd);
  const lastLogPath = join(kstackDir, 'last-verify.log');
  const safeRun = String(runId || 'run_adhoc').replace(/[^A-Za-z0-9._-]/g, '_');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runLogPath = join(logsDir, `${safeRun}-${stamp}-${process.pid}.log`);
  const redacted = truncateLogBytes(redactSensitiveText(rawOutput), maxBytes);

  try {
    mkdirSync(logsDir, { recursive: true });
    const tmpRun = runLogPath + '.' + randomUUID() + '.tmp';
    writeFileSync(tmpRun, redacted, { flag: 'wx', mode: 0o600 });
    renameSync(tmpRun, runLogPath);

    const tmpLast = lastLogPath + '.' + randomUUID() + '.tmp';
    writeFileSync(tmpLast, redacted, { flag: 'wx', mode: 0o600 });
    renameSync(tmpLast, lastLogPath);

    pruneLogs(logsDir);
    return {
      logPath: lastLogPath,
      logRef: relative(cwd, runLogPath).replace(/\\/g, '/'),
    };
  } catch {
    return { logPath: lastLogPath, logRef: null };
  }
}

function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${Math.round(ms / 1000)}s`;
}

export function formatProgressLine(event) {
  const run = event.runId ? `[${event.runId}] ` : '';
  const pb = event.playbook || event.action || 'kstack';
  const stepPart = event.step ? (event.totalSteps ? ` ${event.step}/${event.totalSteps}` : ` ${event.step}`) : '';
  const titlePart = event.stepTitle ? ` ${event.stepTitle}` : '';
  const role = event.role || 'Lead';
  const statusBase = event.status === 'RUNNING' && event.attempt > 1
    ? `RETRY ${event.attempt - 1}`
    : String(event.status || 'INFO');
  const elapsed = formatElapsed(event.elapsedMs);
  const liveTag = event.live && event.pid ? ` (LIVE pid:${event.pid})` : event.exitCode !== null && event.exitCode !== undefined ? ` (exit ${event.exitCode})` : '';
  const detail =
    typeof event.evidence === 'string'
      ? event.evidence
      : event.evidence?.summary || event.command || '';
  const nextPart = event.next ? ` | Next: ${event.next}` : '';
  return `${run}${pb}${stepPart}${titlePart} | ${role} | ${statusBase.padEnd(7)} ${elapsed}${liveTag} | ${detail}${nextPart}`.trimEnd();
}

export function runProgressCli(argv) {
  const { flags } = parseFlags(argv, 'progress');
  const cwd = process.cwd();
  const limit = Number(flags.tail || 10);
  const active = readActiveWorkers(cwd);
  const events = readEvents(cwd, { limit });

  let lastVerification = null;
  let playbook = null;
  const statePath = join(cwd, KSTACK_DIR, 'state.json');
  if (existsSync(statePath)) {
    try {
      const state = JSON.parse(readFileSync(statePath, 'utf8'));
      lastVerification = state.lastVerification ?? null;
      playbook = state.playbook ?? null;
    } catch {
      // ignore corrupt state
    }
  }

  const payload = { playbook, active, events, lastVerification };
  if (flags.json) {
    console.log(JSON.stringify(payload, null, 2));
    return 0;
  }

  if (active.length === 0 && events.length === 0) {
    console.log('No active workers or recorded kstack events.');
    return 0;
  }

  if (active.length > 0) {
    console.log('active:');
    for (const w of active) {
      console.log(`  [${w.state}] ${w.workerId} pid=${w.pid} (${formatElapsed(w.elapsedMs)}) ${w.action || ''} ${w.command || ''}`.trimEnd());
    }
  } else {
    console.log('active: none (IDLE)');
  }

  if (events.length > 0) {
    console.log(`recent (${events.length}):`);
    for (const e of events) console.log(`  ${formatProgressLine(e)}`);
  }
  return 0;
}
