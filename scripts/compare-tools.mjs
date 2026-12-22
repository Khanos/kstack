import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { analyzeBlastRadius } from '../lib/blast-radius.mjs';
import { computeStats, runBench } from '../lib/bench.mjs';
import { estimateTokens } from '../lib/cli-utils.mjs';
import { filterVerifyOutput } from '../lib/verify.mjs';
import { rgFiles } from './rg-files.mjs';

const [dir = '.', target = 'lib/cli-utils.mjs', tsc, pytest] = process.argv.slice(2);
const cwd = resolve(dir);
const runs = 15;
function time(fn) {
  fn();
  const samples = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  return computeStats(samples);
}

const native = () => analyzeBlastRadius([target], cwd);
const rg = () => analyzeBlastRadius([target], cwd, 800, rgFiles);
const baseline = native();
const scan = { files: baseline.scan.scanned, equal: isDeepStrictEqual(baseline, rg()),
  tokens: estimateTokens(JSON.stringify(baseline)), native: time(native), rg: time(rg) };
const command = ['git', 'ls-files', '-z'];
const bench = runBench(command, { cwd, warmup: 1, runs });
if (!bench.ok) throw new Error(bench.error);
const raw = execFileSync('hyperfine', ['--style', 'none', '-N', '--warmup', '1', '--runs', String(runs),
  '--export-json', '-', command.join(' ')], { cwd, encoding: 'utf8' });
const hyperfine = computeStats(JSON.parse(raw).results[0].times.map((s) => s * 1000));
const filters = {};
for (const [name, path] of Object.entries({ tsc, pytest })) {
  if (!path) continue;
  const log = readFileSync(path, 'utf8');
  const replay = (cmd) => filterVerifyOutput(log, 1, 40, cmd).join('\n');
  filters[name] = { raw: estimateTokens(log), generic: estimateTokens(replay([])),
    specific: estimateTokens(replay([name])), times: time(() => replay([name])) };
}
console.log(JSON.stringify({ scan, bench: { native: bench.stats, hyperfine }, filters }, null, 2));
