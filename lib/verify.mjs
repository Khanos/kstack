import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { basename, join } from 'node:path';
import { estimateTokens, parseFlags } from './cli-utils.mjs';

const SUMMARY_LINE_RE =
  /\b(passed|failed|failing|passing|tests?|suites?|assertions?|ok\b|errors?|warnings?|skipped|duration|time:|\d+\s+pass|\d+\s+fail)/i;
const FAILURE_LINE_RE =
  /\b(fail|failed|failing|error|exception|assert|expected|received|traceback|panic|not ok|✗|✖|×)\b/i;

function specificLines(lines, command) {
  const name = basename(command[0] || '').replace(/\.(cmd|exe)$/, '');
  if (name === 'tsc' && lines.some((line) => /\berror TS\d+:/.test(line))) {
    // Drop --listFiles chatter but retain continuations and non-compiler errors.
    return lines.filter((line) => !/^(?:\/|[A-Za-z]:[\\/]).+\.[cm]?[jt]sx?$/.test(line));
  }
  const pytest = ['pytest', 'py.test'].includes(name) ||
    (/^python[\d.]*$/.test(name) && command[1] === '-m' && command[2] === 'pytest');
  if (pytest && lines.some((line) => /^(?:FAILED|ERROR) \S+/.test(line))) {
    return lines.filter((line) => /^(?:FAILED |ERROR |E\s+|> |.*:\d+: |.*\b(?:Error|Exception):|=+ .* failed)/.test(line));
  }
}

export function filterVerifyOutput(rawOutput, exitCode, maxLines = 40, command = []) {
  const lines = rawOutput
    .replace(/\x1b\[[0-9;]*m/g, '')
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

export function runVerify(cmdArgs, options = {}) {
  const cwd = options.cwd || process.cwd();
  const maxLines = Number(options.maxLines || 40);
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
    maxBuffer: 20 * 1024 * 1024,
  });

  const durationMs = Date.now() - start;
  const outcome = classifyResult(res, timeoutMs);
  const { exitCode } = outcome;
  const rawOutput = [res.stdout || '', res.stderr || '', res.error ? String(res.error.message) : '']
    .filter(Boolean)
    .join('\n');

  const logDir = join(cwd, '.kstack');
  const logPath = join(logDir, 'last-verify.log');
  try {
    mkdirSync(logDir, { recursive: true });
    writeFileSync(logPath, rawOutput, 'utf8');
  } catch {
    // Non-fatal if cwd is read-only
  }

  const filteredLines = filterVerifyOutput(rawOutput, exitCode, maxLines, cmdArgs);
  const filteredText = filteredLines.join('\n');
  const rawTokens = estimateTokens(rawOutput);
  const filteredTokens = estimateTokens(filteredText);

  return {
    ok: exitCode === 0,
    ...outcome,
    signal: res.signal ?? null,
    errorCode: res.error?.code ?? null,
    command: cmdArgs.join(' '),
    durationMs,
    logPath,
    rawTokens,
    filteredTokens,
    savedTokens: Math.max(0, rawTokens - filteredTokens),
    output: filteredLines,
  };
}

export function runVerifyCli(argv) {
  const { flags, positional, passthrough } = parseFlags(argv, 'verify');
  const cmdArgs = passthrough.length > 0 ? passthrough : positional;

  if (cmdArgs.length === 0) {
    console.error('Usage: kstack verify [--max-lines 40] [--timeout-ms N] [--json] -- <command> [args...]');
    return 2;
  }

  const result = runVerify(cmdArgs, {
    timeoutMs: flags['timeout-ms'],
    maxLines: flags['max-lines'] || 40,
    shell: Boolean(flags.shell),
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
  if (result.savedTokens > 50) {
    console.log(
      `[tokens] raw~${result.rawTokens} -> filtered~${result.filteredTokens} (saved ~${result.savedTokens} tokens; full log: .kstack/last-verify.log)`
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
