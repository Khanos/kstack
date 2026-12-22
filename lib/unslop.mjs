import { existsSync, readFileSync } from 'node:fs';
import { parseFlags } from './cli-utils.mjs';

const BUZZWORDS = [
  ['delve', 'explore / examine'],
  ['tapestry', 'mix / structure'],
  ['leverage', 'use'],
  ['comprehensive', 'full / complete (or state exact scope)'],
  ['robust', 'reliable (or state exact property)'],
  ['seamless', 'smooth / direct'],
  ['holistic', 'end-to-end / full'],
  ['game-changer', 'concrete impact'],
  ['synergy', 'combination'],
  ['streamline', 'simplify / speed up'],
  ['utilize', 'use'],
  ['facilitate', 'enable / help'],
  ['paramount', 'critical / required'],
  ['cutting-edge', 'modern / specific version'],
  ['elevate', 'improve'],
];

const FILLER_PHRASES = [
  /it is worth noting that/i,
  /it'?s important to note( that)?/i,
  /in order to/i,
  /as mentioned earlier/i,
  /at the end of the day/i,
  /needless to say/i,
  /simply put/i,
  /in conclusion,?/i,
];

const SYCOPHANCY = [
  /^(great question|certainly|absolutely|of course|i'?d be happy to|sure thing)[!.,]/i,
];

export function analyzeProse(text) {
  const lines = text.split(/\r?\n/);
  const findings = [];
  let inCodeFence = false;
  let emDashCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const lineNo = i + 1;
    const dashes = (line.match(/—/g) || []).length;
    emDashCount += dashes;

    for (const [word, suggestion] of BUZZWORDS) {
      const re = new RegExp(`\\b${word}\\b`, 'i');
      const m = line.match(re);
      if (m) {
        findings.push({
          line: lineNo,
          rule: 'buzzword',
          match: m[0],
          suggestion: `Replace "${m[0]}" with: ${suggestion}`,
        });
      }
    }

    for (const re of FILLER_PHRASES) {
      const m = line.match(re);
      if (m) {
        findings.push({
          line: lineNo,
          rule: 'filler',
          match: m[0],
          suggestion: `Cut filler phrase "${m[0]}"`,
        });
      }
    }

    for (const re of SYCOPHANCY) {
      const m = line.match(re);
      if (m) {
        findings.push({
          line: lineNo,
          rule: 'sycophancy',
          match: m[0],
          suggestion: `Delete sycophantic opener "${m[0]}"`,
        });
      }
    }
  }

  const proseLines = Math.max(1, lines.filter((l) => l.trim().length > 0).length);
  if (emDashCount > Math.max(2, Math.floor(proseLines / 5))) {
    findings.push({
      line: 1,
      rule: 'em-dash-overuse',
      match: `${emDashCount} em-dashes`,
      suggestion: 'Prefer short declarative sentences over long em-dashes (—)',
    });
  }

  return {
    clean: findings.length === 0,
    findings,
  };
}

export function runUnslopCli(argv) {
  const { flags, positional } = parseFlags(argv, 'unslop');
  let text = '';

  if (flags.text) {
    text = String(flags.text);
  } else if (positional[0]) {
    if (!existsSync(positional[0])) {
      console.error(`File not found: ${positional[0]}`);
      return 2;
    }
    text = readFileSync(positional[0], 'utf8');
  } else if (!process.stdin.isTTY) {
    text = readFileSync(0, 'utf8');
  } else {
    console.error('Usage: kstack unslop <file> | kstack unslop --text "..." | cat PR.md | kstack unslop');
    return 2;
  }

  const result = analyzeProse(text);
  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return result.clean || flags.warn ? 0 : 1;
  }

  if (result.clean) {
    console.log('[kstack unslop] CLEAN.');
    return 0;
  }

  console.log(`[kstack unslop] Found ${result.findings.length} prose issue(s):`);
  for (const f of result.findings) {
    console.log(`  L${f.line} [${f.rule}] ${f.suggestion}`);
  }
  return flags.warn ? 0 : 1;
}
