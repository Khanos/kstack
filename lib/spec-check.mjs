import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parseFlags } from './cli-utils.mjs';

export function parseSpecRows(content, isTsv = false) {
  const rows = [];
  const lines = content.split(/\r?\n/);

  if (isTsv) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#')) continue;
      if (i === 0 && /^id\t/i.test(line)) continue;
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
  if (!testDir || !existsSync(testDir)) return '';
  let corpus = '';
  function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && /\.(js|mjs|cjs|ts|tsx|py|go|rs)$/i.test(extname(e.name))) {
        corpus += '\n' + readFileSync(full, 'utf8');
      }
    }
  }
  walk(testDir);
  return corpus;
}

export function checkSpecCoverage(specPath, testDir = null) {
  const content = readFileSync(specPath, 'utf8');
  const isTsv = specPath.endsWith('.tsv');
  const rows = parseSpecRows(content, isTsv);
  const corpus = collectTestCorpus(testDir);

  const evaluated = rows.map((row) => {
    const referencedInTests = corpus.length > 0 && corpus.includes(row.id);
    const covered = row.status === 'done' || row.status === 'covered' || referencedInTests;
    return { ...row, referencedInTests, covered };
  });

  const gaps = evaluated.filter((r) => !r.covered);
  return {
    specPath,
    total: evaluated.length,
    covered: evaluated.length - gaps.length,
    gaps,
    rows: evaluated,
  };
}

export function runSpecCheckCli(argv) {
  const { flags, positional } = parseFlags(argv, 'spec-check');
  const specPath = positional[0];
  if (!specPath || !existsSync(specPath)) {
    console.error('Usage: kstack spec-check <spec.md|rows.tsv> [--tests <dir>] [--json]');
    return 2;
  }

  const result = checkSpecCoverage(specPath, flags.tests ? String(flags.tests) : null);
  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return result.gaps.length === 0 ? 0 : 1;
  }

  console.log(`[kstack spec-check] ${result.covered}/${result.total} requirements covered (${result.gaps.length} gap(s))`);
  for (const g of result.gaps) {
    console.log(`  [GAP] ${g.id}: ${g.requirement}`);
  }
  return result.gaps.length === 0 ? 0 : 1;
}
