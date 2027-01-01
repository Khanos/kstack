import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { basename, join } from 'node:path';
import { estimateTokens, parseFlags } from './cli-utils.mjs';
import {
  clearActiveHeartbeat,
  countPriorFailures,
  emitEvent,
  formatProgressLine,
  writeActiveHeartbeat,
  writeVerifyLog,
} from './events.mjs';
import { computeWorktreeFingerprint } from './freshness.mjs';
import { replaceJson, withLock } from './persistence.mjs';
import { redactSecrets, redactSensitiveText } from './redact.mjs';

const SUMMARY_LINE_RE =
  /\b(passed|failed|failing|passing|tests?|suites?|assertions?|ok\b|errors?|warnings?|skipped|duration|time:|\d+\s+pass|\d+\s+fail)/i;
const FAILURE_LINE_RE =
  /\b(fail|failed|failing|error|exception|assert|expected|received|traceback|panic|not ok|✗|✖|×)\b/i;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;

function stripAnsi(text) {
  return String(text || '').replace(/\x1b\[[0-9;]*m/g, '');
}

function normalizeSignatureKey(kind, message, location) {
  const norm = `${kind}|${message}|${location}`
    .replace(/0x[0-9a-f]+/gi, '0x<hex>')
    .replace(/\b\d{4}-\d{2}-\d{2}T[\d:.]+Z\b/g, '<ts>')
    .replace(/\b\d+ms\b/g, '<ms>')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return 'sig:' + createHash('sha256').update(norm).digest('hex').slice(0, 4);
}

function inferKindAndMessage(lines, fallbackKind = 'failure') {
  for (const line of lines) {
    const m = /(TypeError|ReferenceError|RangeError|SyntaxError|AssertionError|TimeoutError|Error|Exception):\s*(.+)/.exec(line);
    if (m) return { kind: m[1], message: `${m[1]}: ${m[2].trim().slice(0, 140)}` };
  }
  const first = lines[0]?.trim() || fallbackKind;
  return { kind: fallbackKind, message: first.slice(0, 140) };
}

function inferLocation(lines) {
  for (const line of lines) {
    const tsLoc = /^([^\s(]+\.[cm]?[jt]sx?)\((\d+),(\d+)\):\s*error TS\d+/.exec(line);
    if (tsLoc) return `${tsLoc[1]}:${tsLoc[2]}`;
    const stackLoc = /\(?((?:[A-Za-z]:)?[^\s():]+\.(?:[cm]?[jt]sx?|py|go|rs)):(\d+)(?::\d+)?\)?/.exec(line);
    if (stackLoc && !stackLoc[1].includes('node:internal')) return `${stackLoc[1]}:${stackLoc[2]}`;
  }
  return '';
}

function addSignature(map, { kind, message, location, sampleLines, logLine }) {
  const id = normalizeSignatureKey(kind, message, location);
  if (map.has(id)) {
    const entry = map.get(id);
    entry.count += 1;
    return;
  }
  map.set(id, {
    id,
    count: 1,
    kind,
    location,
    message,
    logLine,
    sampleLines: sampleLines.slice(0, 4),
  });
}

export function extractFailureSignatures(rawOutput, command = []) {
  const lines = stripAnsi(rawOutput).split(/\r?\n/);
  const map = new Map();
  const cmdName = basename(command[0] || '').replace(/\.(cmd|exe)$/, '');

  if (cmdName === 'tsc') {
    for (let i = 0; i < lines.length; i++) {
      const m = /^(.+?)\((\d+),\d+\):\s*error (TS\d+):\s*(.+)$/.exec(lines[i]);
      if (m) {
        addSignature(map, {
          kind: m[3],
          message: `${m[3]}: ${m[4].trim().slice(0, 140)}`,
          location: `${m[1]}:${m[2]}`,
          sampleLines: [lines[i].trim()],
          logLine: i + 1,
        });
      }
    }
    if (map.size > 0) return [...map.values()].sort((a, b) => b.count - a.count);
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    // node:test / TAP / pytest / vitest / jest / go / cargo failure headers
    const isNodeFail = /^(?:✖|×|not ok)\s+\S+/.test(trimmed);
    const isPyFail = /^(?:FAILED|ERROR)\s+\S+/.test(trimmed);
    const isVitestFail = /^FAIL\s+\S+/.test(trimmed);
    const isGoFail = /^---\s+FAIL:\s+\S+/.test(trimmed);
    const isCargoFail = /^test\s+\S+\s+\.\.\.\s+FAILED$/.test(trimmed);
    const isErrorLine = /^(?:TypeError|ReferenceError|RangeError|SyntaxError|AssertionError|TimeoutError|Error|Exception):\s+/.test(trimmed);

    if (isNodeFail || isPyFail || isVitestFail || isGoFail || isCargoFail || isErrorLine) {
      const block = [];
      let end = Math.min(lines.length, i + 6);
      for (let j = i; j < end; j++) {
        const cur = lines[j].trim();
        if (!cur) continue;
        if (j > i && /^(?:✖|×|not ok|✔|ok|PASS|FAIL|FAILED|ERROR|--- FAIL:)\s/.test(cur)) {
          end = j;
          break;
        }
        block.push(cur);
      }
      const fallback = isPyFail ? 'pytest' : isGoFail ? 'go-test' : isCargoFail ? 'cargo-test' : 'failure';
      const { kind, message } = inferKindAndMessage(block, fallback);
      const location = inferLocation(block);
      addSignature(map, { kind, message, location, sampleLines: block, logLine: i + 1 });
      i = Math.max(i, end - 1);
    }
  }

  if (map.size === 0) {
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed && FAILURE_LINE_RE.test(trimmed)) {
        const { kind, message } = inferKindAndMessage([trimmed], 'failure');
        addSignature(map, {
          kind,
          message,
          location: inferLocation([trimmed]),
          sampleLines: [trimmed],
          logLine: i + 1,
        });
      }
    }
  }

  return [...map.values()].sort((a, b) => b.count - a.count);
}

function specificLines(lines, command) {
  const name = basename(command[0] || '').replace(/\.(cmd|exe)$/, '');
  if (name === 'tsc' && lines.some((line) => /\berror TS\d+:/.test(line))) {
    return lines.filter((line) => !/^(?:\/|[A-Za-z]:[\\/]).+\.[cm]?[jt]sx?$/.test(line));
  }
  const pytest = ['pytest', 'py.test'].includes(name) ||
    (/^python[\d.]*$/.test(name) && command[1] === '-m' && command[2] === 'pytest');
  if (pytest && lines.some((line) => /^(?:FAILED|ERROR) \S+/.test(line))) {
    return lines.filter((line) => /^(?:FAILED |ERROR |E\s+|> |.*:\d+: |.*\b(?:Error|Exception):|=+ .* failed)/.test(line));
  }
}

export function filterVerifyOutput(rawOutput, exitCode, maxLines = 40, command = [], options = {}) {
  const lines = stripAnsi(rawOutput)
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);

  if (exitCode === 0) {
    const summaryLines = lines.filter((l) => SUMMARY_LINE_RE.test(l));
    const tail = summaryLines.length > 0 ? summaryLines.slice(-6) : lines.slice(-5);
    return tail;
  }

  let selected = specificLines(lines, command);
  const matchedIndexes = new Set();
  for (let i = 0; !selected && i < lines.length; i++) {
    if (FAILURE_LINE_RE.test(lines[i])) {
      for (let j = Math.max(0, i - 1); j <= Math.min(lines.length - 1, i + 2); j++) {
        matchedIndexes.add(j);
      }
    }
  }

  if (!selected && matchedIndexes.size > 0) {
    selected = [...matchedIndexes].sort((a, b) => a - b).map((idx) => lines[idx]);
  } else if (!selected) {
    selected = lines.slice(-maxLines);
  }

  const dedupe = options.dedupe !== false;
  if (dedupe) {
    const signatures = options.signatures ?? extractFailureSignatures(rawOutput, command);
    const hasDuplicates = signatures.some((s) => s.count > 1);
    if (signatures.length > 0 && (hasDuplicates || selected.length > maxLines)) {
      const total = signatures.reduce((sum, s) => sum + s.count, 0);
      const header = `[failures] ${signatures.length} distinct signature(s) across ${total} failing check(s) (see .kstack/last-verify.log)`;
      const sigLines = signatures.map((s, idx) => {
        const loc = s.location ? ` @ ${s.location}` : '';
        return `${idx + 1}. [${s.id}] (x${s.count}) ${s.message}${loc} (log:L${s.logLine})`;
      });
      if (sigLines.length + 1 <= maxLines) return [header, ...sigLines];
      return [
        header,
        ...sigLines.slice(0, Math.max(1, maxLines - 2)),
        `... (${sigLines.length - Math.max(1, maxLines - 2)} more signature(s) omitted; see .kstack/last-verify.log) ...`,
      ];
    }
  }

  if (selected.length > maxLines) {
    const headCount = Math.floor(maxLines * 0.7);
    const tailCount = maxLines - headCount;
    selected = [
      ...selected.slice(0, headCount),
      `... (${selected.length - maxLines} lines omitted; see .kstack/last-verify.log) ...`,
      ...selected.slice(-tailCount),
    ];
  }

  return selected;
}

function classifyResult({ status, signal, error }, timeoutMs) {
  function failure(exitCode, failureKind, reason) {
    return { exitCode, failureKind, reason };
  }

  if (error) {
    switch (error.code) {
      case 'ETIMEDOUT':
        return failure(124, 'timeout', `Command timed out after ${timeoutMs} ms`);
      case 'ENOBUFS':
        return failure(1, 'overflow', 'Command exceeded the 20 MiB output buffer');
      case 'ENOENT':
        return failure(127, 'not-found', error.message);
      default:
        return failure(1, 'spawn', error.message);
    }
  }
  if (signal) {
    const number = constants.signals[signal];
    return failure(number ? 128 + number : 1, 'signal', `Process terminated by ${signal}`);
  }
  if (status === 0) return { exitCode: 0, failureKind: null, reason: null };
  if (status == null) return failure(1, 'unknown', 'Process ended without an exit status');
  return failure(status, 'exit', `Command exited with status ${status}`);
}

function validTimeout(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
}

function isReadOnly(options) {
  return Boolean(options.noLog) || process.env.KSTACK_READ_ONLY === '1';
}

function readStateMeta(cwd) {
  const statePath = join(cwd, '.kstack', 'state.json');
  if (!existsSync(statePath)) return null;
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    return null;
  }
}

function recordLastVerification(cwd, command, exitCode, logRef = null) {
  const statePath = join(cwd, '.kstack', 'state.json');
  if (!existsSync(statePath) || exitCode !== 0) return;
  const fingerprint = computeWorktreeFingerprint(cwd);
  if (!fingerprint.ok) return;
  try {
    withLock(statePath, () => {
      if (!existsSync(statePath)) return;
      const state = JSON.parse(readFileSync(statePath, 'utf8'));
      state.lastVerification = {
        command,
        exitCode,
        at: new Date().toISOString(),
        logRef,
        fingerprint,
      };
      replaceJson(statePath, state);
    });
  } catch {
    // non-fatal
  }
}

function finalizeResult(cmdArgs, rawOutput, outcome, signal, errorCode, durationMs, options) {
  const cwd = options.cwd || process.cwd();
  const maxLines = Number(options.maxLines || 40);
  const noLog = isReadOnly(options);
  const { exitCode } = outcome;
  const safeOutput = redactSecrets(rawOutput);
  const signatures = exitCode === 0 ? [] : extractFailureSignatures(safeOutput, cmdArgs);

  let logPath = null;
  let logRef = null;
  if (!noLog) {
    const state = readStateMeta(cwd);
    const runId = options.runId || state?.runId || 'run_adhoc';
    if (options.useLegacyLog) {
      const logDir = join(cwd, '.kstack');
      logPath = join(logDir, 'last-verify.log');
      try {
        mkdirSync(logDir, { recursive: true });
        writeFileSync(logPath, redactSensitiveText(rawOutput), 'utf8');
      } catch {
        // Non-fatal if cwd is read-only
      }
    } else {
      const written = writeVerifyLog(cwd, { runId, rawOutput });
      logPath = written.logPath;
      logRef = written.logRef;
    }
    if (exitCode === 0) recordLastVerification(cwd, cmdArgs.join(' '), exitCode, logRef);
  }

  const filteredLines = filterVerifyOutput(safeOutput, exitCode, maxLines, cmdArgs, {
    dedupe: options.dedupe !== false,
    signatures,
  });
  const filteredText = filteredLines.join('\n');
  const rawTokens = estimateTokens(safeOutput);
  const filteredTokens = estimateTokens(filteredText);

  return {
    ok: exitCode === 0,
    ...outcome,
    signal: signal ?? null,
    errorCode: errorCode ?? null,
    command: cmdArgs.join(' '),
    durationMs,
    logPath,
    logRef,
    signatures,
    rawTokens,
    filteredTokens,
    savedTokens: Math.max(0, rawTokens - filteredTokens),
    output: filteredLines,
  };
}

export function runVerify(cmdArgs, options = {}) {
  const cwd = options.cwd || process.cwd();
  const start = Date.now();
  const { timeoutMs } = options;
  if (timeoutMs !== undefined && !validTimeout(timeoutMs)) {
    throw new RangeError('timeoutMs must be a positive 32-bit integer');
  }
  const [cmd, ...args] = cmdArgs;
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    shell: options.shell ?? false,
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer: MAX_OUTPUT_BYTES,
  });

  const durationMs = Date.now() - start;
  const outcome = classifyResult(res, timeoutMs);
  const rawOutput = [res.stdout || '', res.stderr || '', res.error ? String(res.error.message) : '']
    .filter(Boolean)
    .join('\n');

  return finalizeResult(
    cmdArgs,
    rawOutput,
    outcome,
    res.signal ?? null,
    res.error?.code ?? null,
    durationMs,
    { ...options, useLegacyLog: true }
  );
}

function shouldStreamProgress(options) {
  if (options.quiet || options.json) return false;
  if (process.env.KSTACK_PROGRESS === '1') return true;
  if (process.env.KSTACK_PROGRESS === '0') return false;
  return Boolean(process.stderr.isTTY && !process.env.CI);
}

export async function runVerifyAsync(cmdArgs, options = {}) {
  const cwd = options.cwd || process.cwd();
  const start = Date.now();
  const { timeoutMs } = options;
  if (timeoutMs !== undefined && !validTimeout(timeoutMs)) {
    throw new RangeError('timeoutMs must be a positive 32-bit integer');
  }

  const noLog = isReadOnly(options);
  const state = noLog ? null : readStateMeta(cwd);
  const runId = options.runId || state?.runId || 'run_adhoc';
  const playbook = state?.playbook ?? null;
  const stepNum = options.step ?? (state?.steps?.find((s) => s.status === 'in_progress')?.number ?? null);
  const totalSteps = state?.steps?.length ?? null;
  const stepTitle = stepNum && state?.steps ? (state.steps.find((s) => s.number === stepNum)?.title ?? null) : null;
  const stepId = playbook && stepNum ? `${playbook}:${stepNum}` : null;
  const role = options.role || 'Verifier';
  const workerId = options.workerId || `verify-${process.pid}`;
  const command = cmdArgs.join(' ');
  const priorFailures = noLog ? 0 : countPriorFailures(cwd, { runId, stepId, action: 'verify' });
  const attempt = priorFailures + 1;
  const streamStderr = shouldStreamProgress(options);

  const emitProgress = (payload) => {
    const ev = emitEvent(cwd, {
      runId,
      stepId,
      playbook,
      step: stepNum,
      totalSteps,
      stepTitle,
      role,
      workerId,
      action: 'verify',
      command,
      attempt,
      ...payload,
    }, { noLog });
    if (streamStderr) {
      process.stderr.write(formatProgressLine(ev) + '\n');
    }
    return ev;
  };

  const startedAt = new Date().toISOString();
  writeActiveHeartbeat(cwd, workerId, {
    runId, stepId, playbook, step: stepNum, role, action: 'verify', command, pid: process.pid, startedAt,
  }, { noLog });
  emitProgress({ status: 'RUNNING', live: true, pid: process.pid, elapsedMs: 0, evidence: command });

  const [cmd, ...args] = cmdArgs;
  let child = null;
  let timedOut = false;
  let overflowed = false;
  let interruptedSignal = null;
  let spawnError = null;
  let byteLength = 0;
  const chunks = [];
  let timer = null;
  let beatTimer = null;

  const killGroup = () => {
    if (!child?.pid) return;
    if (process.platform !== 'win32') {
      try {
        process.kill(-child.pid, 'SIGKILL');
        return;
      } catch {
        // fallback to direct kill
      }
    }
    try {
      child.kill('SIGKILL');
    } catch {
      // already dead
    }
  };

  const onSig = (sig) => () => {
    interruptedSignal ??= sig;
    killGroup();
  };
  const onInt = onSig('SIGINT');
  const onTerm = onSig('SIGTERM');
  process.on('SIGINT', onInt);
  process.on('SIGTERM', onTerm);

  const closeResult = await new Promise((resolveDone) => {
    try {
      child = spawn(cmd, args, {
        cwd,
        shell: options.shell ?? false,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolveDone({ status: null, signal: null, error: err });
      return;
    }

    const onData = (buf) => {
      if (overflowed) return;
      byteLength += buf.length;
      if (byteLength > MAX_OUTPUT_BYTES) {
        overflowed = true;
        killGroup();
        return;
      }
      chunks.push(buf);
    };

    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);

    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        timedOut = true;
        killGroup();
      }, timeoutMs);
      timer.unref?.();
    }

    if (!noLog || streamStderr) {
      beatTimer = setInterval(() => {
        writeActiveHeartbeat(cwd, workerId, {
          runId, stepId, playbook, step: stepNum, role, action: 'verify', command, pid: process.pid, startedAt,
        }, { noLog });
        if (streamStderr) {
          process.stderr.write(formatProgressLine({
            runId, playbook, step: stepNum, totalSteps, stepTitle, role, action: 'verify',
            status: 'RUNNING', attempt, live: true, pid: child?.pid ?? process.pid,
            elapsedMs: Date.now() - start, command,
          }) + '\n');
        }
      }, 2000);
      beatTimer.unref?.();
    }

    child.on('error', (err) => {
      spawnError = err;
    });

    child.on('close', (status, signal) => {
      resolveDone({ status, signal, error: spawnError });
    });
  }).finally(() => {
    if (timer) clearTimeout(timer);
    if (beatTimer) clearInterval(beatTimer);
    process.off('SIGINT', onInt);
    process.off('SIGTERM', onTerm);
    clearActiveHeartbeat(cwd, workerId);
  });

  const durationMs = Date.now() - start;
  let effectiveError = closeResult.error;
  let effectiveSignal = interruptedSignal || closeResult.signal;
  if (timedOut) {
    effectiveError = Object.assign(new Error(`Command timed out after ${timeoutMs} ms`), { code: 'ETIMEDOUT' });
    effectiveSignal = null;
  } else if (overflowed) {
    effectiveError = Object.assign(new Error('Command exceeded the 20 MiB output buffer'), { code: 'ENOBUFS' });
    effectiveSignal = null;
  }

  const outcome = classifyResult(
    { status: closeResult.status, signal: effectiveSignal, error: effectiveError },
    timeoutMs
  );
  const rawBody = Buffer.concat(chunks).toString('utf8');
  const rawOutput = [rawBody, effectiveError ? String(effectiveError.message) : '']
    .filter(Boolean)
    .join('\n');

  const result = finalizeResult(
    cmdArgs,
    rawOutput,
    outcome,
    effectiveSignal ?? null,
    effectiveError?.code ?? null,
    durationMs,
    { ...options, runId, useLegacyLog: false }
  );

  const eventStatus = result.ok
    ? 'PASSED'
    : timedOut
      ? 'TIMED_OUT'
      : interruptedSignal
        ? 'INTERRUPTED'
        : 'FAILED';
  const summaryText = result.ok
    ? (result.output[result.output.length - 1] || 'exit 0')
    : result.signatures.length > 0
      ? `${result.signatures.length} distinct signature(s): ${result.signatures[0].id} ${result.signatures[0].message}`
      : result.reason || `exit ${result.exitCode}`;
  const nextHint = result.ok
    ? null
    : attempt >= 2
      ? '2+ failures: run attack-the-premise before next edit'
      : result.logRef
        ? `Inspect ${result.logRef}`
        : 'Inspect failing output';

  emitProgress({
    status: eventStatus,
    live: false,
    pid: process.pid,
    elapsedMs: durationMs,
    exitCode: result.exitCode,
    evidence: {
      summary: summaryText.slice(0, 180),
      signatures: result.signatures.slice(0, 5).map((s) => `${s.id} (x${s.count}) ${s.message}`),
    },
    logRef: result.logRef,
    next: nextHint,
  });

  return result;
}

export async function runVerifyCli(argv) {
  const { flags, positional, passthrough } = parseFlags(argv, 'verify');
  const cmdArgs = passthrough.length > 0 ? passthrough : positional;

  if (cmdArgs.length === 0) {
    console.error('Usage: kstack verify [--max-lines 40] [--timeout-ms N] [--no-log] [--no-dedupe] [--quiet] [--role <name>] [--step N] [--json] -- <command> [args...]');
    return 2;
  }

  const result = await runVerifyAsync(cmdArgs, {
    timeoutMs: flags['timeout-ms'],
    maxLines: flags['max-lines'] || 40,
    shell: Boolean(flags.shell),
    noLog: Boolean(flags['no-log']),
    dedupe: !flags['no-dedupe'],
    quiet: Boolean(flags.quiet),
    json: Boolean(flags.json),
    role: flags.role,
    step: flags.step,
  });

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return result.exitCode;
  }

  const statusTag = result.ok ? 'PASS' : 'FAIL';
  console.log(
    `[kstack verify] ${statusTag} (exit ${result.exitCode}) | ${result.durationMs}ms | cmd: ${result.command}`
  );
  if (result.reason) console.log(`Reason: ${result.reason}`);
  if (result.savedTokens > 50 && result.logPath) {
    console.log(
      `[tokens] raw~${result.rawTokens} -> filtered~${result.filteredTokens} (saved ~${result.savedTokens} tokens; full log: ${result.logRef || '.kstack/last-verify.log'})`
    );
  }
  if (result.output.length > 0) {
    console.log('---');
    for (const line of result.output) {
      console.log(line);
    }
  }
  return result.exitCode;
}
