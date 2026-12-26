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

export function extractHookCommand(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const toolName = payload.tool_name ?? payload.toolName ?? '';
  if (toolName && !SHELL_TOOLS.has(toolName)) return '';
  const toolInput = payload.tool_input ?? payload.toolInput ?? {};
  return String(toolInput.command ?? toolInput.CommandLine ?? toolInput.cmd ?? '');
}

export function runGuardBashCli(argv) {
  const { flags, positional } = parseFlags(argv, 'guard-bash');

  let commandText = '';
  let hookMode = false;

  if (flags.stdin) {
    hookMode = true;
    const raw = readFileSync(0, 'utf8').trim();
    if (!raw) return 0;
    try {
      const parsed = JSON.parse(raw);
      commandText = extractHookCommand(parsed);
    } catch {
      commandText = raw;
    }
  } else if (flags.command) {
    commandText = flags.command;
  } else if (positional.length > 0) {
    commandText = positional.join(' ');
  } else {
    throw new UsageError('Usage: kstack guard-bash "<command>" [--warn] [--json] | kstack guard-bash --stdin');
  }

  const reason = detectHookBypass(commandText);
  const flagged = Boolean(reason);
  const advice = flagged
    ? `RED FLAG: ${reason} -- verification hooks will not run; check: is skipping them intended? Run \`kstack deslop --staged && kstack tamper --staged\` manually and explain why in the commit message.`
    : '';

  if (hookMode) {
    if (flagged) {
      // Claude Code / Codex PreToolUse advisory contract (never denies, injects context)
      console.log(
        JSON.stringify({
          systemMessage: advice,
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            additionalContext: advice,
          },
        })
      );
    }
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
