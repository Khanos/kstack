import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateTokens, parseFlags } from './cli-utils.mjs';

const SUMMARY_LINE_RE =
  /\b(passed|failed|failing|passing|tests?|suites?|assertions?|ok\b|errors?|warnings?|skipped|duration|time:|\d+\s+pass|\d+\s+fail)/i;
const FAILURE_LINE_RE =
  /\b(fail|failed|failing|error|exception|assert|expected|received|traceback|panic|not ok|✗|✖|×)\b/i;

export function filterVerifyOutput(rawOutput, exitCode, maxLines = 40) {
  const lines = rawOutput
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);

  if (exitCode === 0) {
    const summaryLines = lines.filter((l) => SUMMARY_LINE_RE.test(l));
    const tail = summaryLines.length > 0 ? summaryLines.slice(-6) : lines.slice(-5);
    return tail;
  }

  const matchedIndexes = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (FAILURE_LINE_RE.test(lines[i])) {
      for (let j = Math.max(0, i - 1); j <= Math.min(lines.length - 1, i + 2); j++) {
        matchedIndexes.add(j);
      }
    }
  }

  let selected;
  if (matchedIndexes.size > 0) {
    selected = [...matchedIndexes].sort((a, b) => a - b).map((idx) => lines[idx]);
  } else {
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

export function runVerify(cmdArgs, options = {}) {
  const cwd = options.cwd || process.cwd();
  const maxLines = Number(options.maxLines || 40);
  const start = Date.now();

  const [cmd, ...args] = cmdArgs;
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    shell: options.shell ?? false,
    maxBuffer: 20 * 1024 * 1024,
  });

  const durationMs = Date.now() - start;
  const exitCode = res.status ?? (res.error ? 1 : 0);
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

  const filteredLines = filterVerifyOutput(rawOutput, exitCode, maxLines);
  const filteredText = filteredLines.join('\n');
  const rawTokens = estimateTokens(rawOutput);
  const filteredTokens = estimateTokens(filteredText);

  return {
    ok: exitCode === 0,
    exitCode,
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
  const { flags, positional, passthrough } = parseFlags(argv);
  const cmdArgs = passthrough.length > 0 ? passthrough : positional;

  if (cmdArgs.length === 0) {
    console.error('Usage: kstack verify [--max-lines 40] [--json] -- <command> [args...]');
    return 2;
  }

  const result = runVerify(cmdArgs, {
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
