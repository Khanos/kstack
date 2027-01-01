// Deterministic git hook-bypass detector (ported from smixs/code-quality, MIT).
import { readFileSync } from 'node:fs';
import { parseFlags, UsageError } from './cli-utils.mjs';

function tokenizeCommands(source) {
  const result = [];
  let command = [];
  let word = '';
  let quote = '';
  let quoted = false;
  let active = false;

  const endWord = () => {
    if (active) command.push({ value: word, quoted });
    word = '';
    quoted = false;
    active = false;
  };
  const endCommand = () => {
    endWord();
    if (command.length) result.push(command);
    command = [];
  };

  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\' && quote !== "'") {
      active = true;
      word += source[++i] ?? '';
    } else if (quote) {
      if (c === quote) quote = '';
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      quoted = true;
      active = true;
    } else if (c === '#' && !active) {
      while (i < source.length && source[i] !== '\n') i++;
      endCommand();
    } else if (/\s/.test(c)) {
      if (c === '\n') endCommand();
      else endWord();
    } else if (/[;&|()]/.test(c)) {
      endCommand();
    } else {
      word += c;
      active = true;
    }
  }
  endCommand();
  return result;
}

const isGitToken = (value) => value === 'git' || value.endsWith('/git');
const isHookPath = (value) => /^core\.hooksPath(?:=|$)/i.test(value);
const isEnvAssignment = (value) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(value);

export function detectHookBypass(source) {
  for (const words of tokenizeCommands(String(source || ''))) {
    const first = words.findIndex((word) => !isEnvAssignment(word.value));
    const gitIndex = words.findIndex(
      (word, i) =>
        isGitToken(word.value) &&
        (i === first || (first >= 0 && ['env', 'command', 'exec', 'sudo'].includes(words[first].value)))
    );
    if (gitIndex < 0) continue;

    const args = words.slice(gitIndex + 1).map((word) => word.value);
    let subcommand = '';
    let start = 0;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '-c' || arg === '--config') {
        if (isHookPath(args[i + 1] ?? '')) return 'git -c core.hooksPath changes the configured hooks';
        i++;
      } else if (
        (arg.startsWith('-c') && arg !== '-c' && isHookPath(arg.slice(2))) ||
        /^--config=core\.hooksPath(?:=|$)/i.test(arg)
      ) {
        return 'git -c core.hooksPath changes the configured hooks';
      } else if (arg === '-C' || arg === '--git-dir' || arg === '--work-tree') {
        i++;
      } else if (!arg.startsWith('-')) {
        subcommand = arg;
        start = i + 1;
        break;
      }
    }

    if (subcommand === 'config') {
      const rest = args.slice(start);
      if (rest.some(isHookPath)) return 'git config core.hooksPath changes the configured hooks';
    }
    if (subcommand !== 'commit' && subcommand !== 'push') continue;

    const rest = args.slice(start);
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i];
      if (arg === '--') break;
      if (['-m', '--message', '-F', '--file', '-t', '--template', '-c', '-C', '--reedit-message', '--reuse-message'].includes(arg)) {
        i++;
        continue;
      }
      if (/^(?:--message|--file|--template|--reedit-message|--reuse-message)=/.test(arg) || /^-[mFtcC].+/.test(arg)) {
        continue;
      }
      if (arg === '--no-verify' || (subcommand === 'commit' && arg === '-n')) {
        return `git ${subcommand} ${arg} skips verification hooks`;
      }
      if (subcommand === 'commit' && /^-[^-]/.test(arg)) {
        for (const flag of arg.slice(1)) {
          if (flag === 'n') return `git commit ${arg} skips verification hooks`;
          if ('mFtcC'.includes(flag)) break;
        }
      }
    }
  }
  return '';
}

const SHELL_TOOLS = new Set(['Bash', 'run_terminal_command', 'bash', 'exec_command', 'run_command']);
const VALID_HARNESSES = new Set(['auto', 'claude', 'codex', 'antigravity', 'cursor']);

export function detectHookHarness(payload, explicitHarness = 'auto') {
  const requested = String(explicitHarness || 'auto').toLowerCase();
  if (requested === 'codex') return 'claude';
  if (requested !== 'auto' && VALID_HARNESSES.has(requested)) return requested;
  if (!payload || typeof payload !== 'object') return 'claude';
  if (payload.toolCall && typeof payload.toolCall === 'object') return 'antigravity';
  if (
    payload.hook_event_name === 'beforeShellExecution' ||
    (typeof payload.command === 'string' && !payload.tool_name && !payload.toolName)
  ) {
    return 'cursor';
  }
  return 'claude';
}

export function extractHookCommand(payload) {
  if (!payload || typeof payload !== 'object') return '';
  if (payload.toolCall && typeof payload.toolCall === 'object') {
    const name = payload.toolCall.name ?? '';
    if (name && !SHELL_TOOLS.has(name)) return '';
    const args = payload.toolCall.args ?? {};
    return String(args.CommandLine ?? args.command ?? args.cmd ?? '');
  }
  const toolName = payload.tool_name ?? payload.toolName ?? '';
  if (toolName && !SHELL_TOOLS.has(toolName)) return '';
  if (!toolName && typeof payload.command === 'string') return payload.command;
  const toolInput = payload.tool_input ?? payload.toolInput ?? {};
  return String(toolInput.command ?? toolInput.CommandLine ?? toolInput.cmd ?? '');
}

export function formatHookResponse(harness, flagged, advice, block = false) {
  if (harness === 'antigravity') {
    if (!flagged) return { decision: 'allow' };
    return { decision: block ? 'deny' : 'ask', reason: advice };
  }
  if (harness === 'cursor') {
    if (!flagged) return { permission: 'allow' };
    return {
      permission: block ? 'deny' : 'ask',
      userMessage: advice,
      agentMessage: advice,
    };
  }
  if (!flagged) return null;
  const hookSpecificOutput = {
    hookEventName: 'PreToolUse',
    additionalContext: advice,
  };
  if (block) hookSpecificOutput.permissionDecision = 'deny';
  return { systemMessage: advice, hookSpecificOutput };
}

export function runGuardBashCli(argv) {
  const { flags, positional } = parseFlags(argv, 'guard-bash');
  const harnessOption = String(flags.harness || 'auto').toLowerCase();
  if (!VALID_HARNESSES.has(harnessOption)) {
    throw new UsageError(`--harness must be one of: ${[...VALID_HARNESSES].join(', ')}`);
  }

  let commandText = '';
  let hookMode = false;
  let parsedPayload = null;

  if (flags.stdin) {
    hookMode = true;
    const raw = readFileSync(0, 'utf8').trim();
    if (!raw) return 0;
    try {
      parsedPayload = JSON.parse(raw);
      commandText = extractHookCommand(parsedPayload);
    } catch {
      if (flags.block) {
        const blockMsg = 'Invalid JSON payload on stdin';
        if (harnessOption === 'antigravity') {
          console.log(JSON.stringify({ decision: 'deny', reason: blockMsg }));
          return 0;
        }
        if (harnessOption === 'cursor') {
          console.log(JSON.stringify({ permission: 'deny', userMessage: blockMsg, agentMessage: blockMsg }));
          return 0;
        }
        console.error(blockMsg);
        return 2;
      }
      commandText = raw;
    }
  } else if (flags.command) {
    commandText = flags.command;
  } else if (positional.length > 0) {
    commandText = positional.join(' ');
  } else {
    throw new UsageError('Usage: kstack guard-bash "<command>" [--warn] [--json] | kstack guard-bash --stdin [--harness auto|claude|codex|antigravity|cursor] [--block]');
  }

  const reason = detectHookBypass(commandText);
  const flagged = Boolean(reason);
  const advice = flagged
    ? `RED FLAG: ${reason} -- verification hooks will not run; check: is skipping them intended? Run \`kstack deslop --staged && kstack tamper --staged\` manually and explain why in the commit message.`
    : '';

  if (hookMode) {
    const harness = detectHookHarness(parsedPayload, harnessOption);
    const response = formatHookResponse(harness, flagged, advice, Boolean(flags.block));
    if (response) console.log(JSON.stringify(response));
    return 0;
  }

  if (flags.json) {
    console.log(JSON.stringify({ clean: !flagged, reason: reason || null, advice: advice || null }, null, 2));
  } else if (flagged) {
    console.log(`[kstack guard-bash] ${flags.warn ? 'WARN' : 'RED FLAG'} | ${advice}`);
  } else {
    console.log('[kstack guard-bash] CLEAN');
  }

  if (flagged && !flags.warn) return 1;
  return 0;
}
