import { proseLines } from './markdown.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parseFlags } from './cli-utils.mjs';

export function parseSpecRows(content, isTsv = false, specKit = false) {
  const rows = [];
  const lines = content.split(/\r?\n/);

  if (specKit) {
    if (isTsv) throw new Error('Spec Kit expects Markdown');
    for (const line of proseLines(content, false)) {
      const match = line.match(/^\s*[-*]\s+(?:\[([ xX])\]\s+)?(?:\*\*)?((?:FR-|SC-|T)\d+):?(?:\*\*)?:?\s+(.+)$/);
      if (match) rows.push({ id: match[2], requirement: match[3].trim(),
        status: match[1]?.toLowerCase() === 'x' ? 'done' : 'pending' });
    }
    return rows;
  }

  if (isTsv) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#')) continue;
      if (rows.length === 0 && /^id\t/i.test(line)) continue;
      const [id = `R${i + 1}`, requirement = '', status = 'pending'] = line.split('\t');
      rows.push({ id: id.trim(), requirement: requirement.trim(), status: status.trim() || 'pending' });
    }
    return rows;
  }

  let idx = 0;
  for (const line of lines) {
    const reqMatch = line.match(/^\s*[-*]\s+(?:\[([ xX])\]\s+)?(?:\[([A-Za-z0-9_-]+)\]\s+)?(.+)$/);
    if (reqMatch) {
      idx += 1;
      const checked = reqMatch[1] && reqMatch[1].toLowerCase() === 'x';
      const id = reqMatch[2] || `REQ-${idx}`;
      rows.push({
        id,
        requirement: reqMatch[3].trim(),
        status: checked ? 'done' : 'pending',
      });
    }
  }
  return rows;
}

function collectTestCorpus(testDir) {
  if (!testDir) return '';
  let corpus = '';
  function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (['.git', 'node_modules', 'coverage', 'dist', 'build'].includes(e.name)) continue;
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && /\.(js|mjs|cjs|ts|tsx|py|go|rs)$/i.test(extname(e.name))) {
        corpus += '\n' + readFileSync(full, 'utf8');
      }
    }
  }
  walk(testDir);
  return corpus;
}

// Only top-level test results count. A comment, diagnostic or nested plan is not a result.
function readTap(path) {
  const tests = new Map();
  if (!path) return tests;
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  if (lines.shift() !== 'TAP version 13') throw new Error('Expected TAP version 13');
  let count = 0;
  let plan = null;
  for (const line of lines) {
    if (!line || /^[\s#]/.test(line)) continue;
    const end = line.match(/^1\.\.(\d+)(?:\s+#.*)?$/);
    if (end && plan === null) {
      plan = Number(end[1]);
      continue;
    }
    const result = line.match(/^(not ok|ok) (\d+)(?: - (.*))?$/);
    if (!result || plan !== null || Number(result[2]) !== ++count) {
      throw new Error('Invalid or interrupted TAP report');
    }
    const title = result[3] || '';
    const passed = result[1] === 'ok' && !/(?:^|\s)#\s*(?:SKIP|TODO)\b/i.test(title);
    for (const match of title.split(/\s+#/)[0].matchAll(/\[([A-Za-z0-9_-]+)\]/g)) {
      const id = match[1];
      if (!tests.has(id)) tests.set(id, []);
      tests.get(id).push({ title, passed });
    }
  }
  if (!count || count !== plan) throw new Error('Missing, empty or incomplete TAP plan');
  return tests;
}

export function checkSpecCoverage(specPath, testDir = null, resultsPath = null, specKit = false) {
  const rows = parseSpecRows(readFileSync(specPath, 'utf8'), specPath.endsWith('.tsv'), specKit);
  if (!rows.length) throw new Error('No requirements found');
  const ids = new Set();
  for (const row of rows) {
    if (!/^[A-Za-z0-9_-]+$/.test(row.id) || !row.requirement || ids.has(row.id)) {
      throw new Error('Invalid or duplicate requirement: ' + row.id);
    }
    ids.add(row.id);
  }
  const references = new Set(collectTestCorpus(testDir).match(/[A-Za-z0-9_-]+/g) || []);
  const results = readTap(resultsPath);
  const evaluated = rows.map((row) => {
    const evidence = results.get(row.id) || [];
    const declared = /^(done|covered)$/i.test(row.status);
    const referencedInTests = references.has(row.id);
    const covered = evidence.length > 0 && evidence.every((entry) => entry.passed);
    return { ...row, declared, referencedInTests, evidence, covered };
  });
  const gaps = evaluated.filter((row) => !row.covered);
  return {
    specPath, resultsPath,
    total: evaluated.length,
    declared: evaluated.filter((row) => row.declared).length,
    referenced: evaluated.filter((row) => row.referencedInTests).length,
    covered: evaluated.length - gaps.length,
    gaps,
    rows: evaluated,
  };
}

export function runSpecCheckCli(argv) {
  const { flags, positional } = parseFlags(argv, 'spec-check');
  let result;
  try {
    if (positional.length !== 1) throw new Error('Expected one Markdown or TSV specification');
    result = checkSpecCoverage(positional[0], flags.tests, flags.results, flags['spec-kit']);
  } catch (error) {
    if (flags.json) console.log(JSON.stringify({ error: error.message }));
    else console.error(error.message);
    return 2;
  }
  if (flags.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log('[kstack spec-check] declared=' + result.declared + ' referenced=' + result.referenced +
      ' covered=' + result.covered + '/' + result.total);
    if (!flags.results) console.log('Supply --results <report.tap> to demonstrate passing tests.');
    for (const gap of result.gaps) console.log('[GAP] ' + gap.id + ': ' + gap.requirement);
  }
  return result.gaps.length ? 1 : 0;
}
