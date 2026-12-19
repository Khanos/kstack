#!/usr/bin/env node

import { runTriageCli } from '../lib/triage.mjs';
import { runRouteCli } from '../lib/route.mjs';
import { runStateCli } from '../lib/state.mjs';
import { runVerifyCli } from '../lib/verify.mjs';
import { runDeslopCli } from '../lib/deslop.mjs';
import { runUnslopCli } from '../lib/unslop.mjs';
import { runRepoMapCli } from '../lib/repo-map.mjs';
import { runAuditSkillsCli } from '../lib/audit-skills.mjs';

const HELP = `kstack — Deterministic-first, token-optimized agent workflows

Usage:
  kstack <command> [options]

Commands:
  triage "<goal>" [--files N] [--tier 0|1|2]     Classify task into Tier 0/1/2 fast path
  route  "<goal>" [--playbook name] [--init]     Match task to 1 playbook + intake principles
  state  <show|init|step|note|reset>             Manage .kstack/state.json playbook checklist
  verify [--max-lines 40] -- <cmd...>            Run command, gate exit code, filter passing noise
  deslop [--staged] [--base HEAD] [--warn]       Deterministic diff slop linter (added lines only)
  unslop <file|--text "..."> [--warn]            Deterministic prose linter (buzzwords/filler/dashes)
  repo-map [--max-files 50] [--symbols]          Compact ~500-token structural repo snapshot
  audit-skills [--compare <upstream-dir>]        Validate SKILL.md files and measure token footprint
  help                                           Show this help
`;

const [cmd, ...rest] = process.argv.slice(2);

let code = 0;
switch (cmd) {
  case 'triage':
    code = runTriageCli(rest);
    break;
  case 'route':
    code = runRouteCli(rest);
    break;
  case 'state':
    code = runStateCli(rest);
    break;
  case 'verify':
    code = runVerifyCli(rest);
    break;
  case 'deslop':
    code = runDeslopCli(rest);
    break;
  case 'unslop':
    code = runUnslopCli(rest);
    break;
  case 'repo-map':
    code = runRepoMapCli(rest);
    break;
  case 'audit-skills':
    code = runAuditSkillsCli(rest);
    break;
  case 'help':
  case '--help':
  case '-h':
  case undefined:
    console.log(HELP);
    code = 0;
    break;
  default:
    console.error(`Unknown command: ${cmd}\n`);
    console.log(HELP);
    code = 2;
}

process.exit(code);
