import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseFlags } from './cli-utils.mjs';

export function computeStats(samples) {
  if (samples.length === 0) return { count: 0, min: 0, median: 0, p95: 0, max: 0, mean: 0, stddev: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const count = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / count;
  const mid = Math.floor(count / 2);
  const median = count % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const p95 = sorted[Math.min(count - 1, Math.ceil(count * 0.95) - 1)];
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / count;
  const stddev = Math.sqrt(variance);
  const round = (n) => Number(n.toFixed(2));

  return {
    count,
    min: round(sorted[0]),
    median: round(median),
    p95: round(p95),
    max: round(sorted[count - 1]),
    mean: round(mean),
    stddev: round(stddev),
  };
}

export function runBench(cmdArgs, options = {}) {
  const runs = Math.max(1, Number(options.runs || 5));
  const warmup = Math.max(0, Number(options.warmup ?? 1));
  const cwd = options.cwd || process.cwd();
  const [cmd, ...args] = cmdArgs;

  for (let w = 0; w < warmup; w++) {
    const res = spawnSync(cmd, args, { cwd, stdio: 'ignore' });
    if (res.status !== 0) {
      return { ok: false, error: `Warmup run ${w + 1} failed with exit ${res.status}`, samples: [] };
    }
  }

  const samples = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const res = spawnSync(cmd, args, { cwd, stdio: 'ignore' });
    const elapsed = performance.now() - t0;
    if (res.status !== 0) {
      return { ok: false, error: `Run ${i + 1} failed with exit ${res.status}`, samples };
    }
    samples.push(Number(elapsed.toFixed(2)));
  }

  return {
    ok: true,
    command: cmdArgs.join(' '),
    warmup,
    samples,
    stats: computeStats(samples),
  };
}

export function runBenchCli(argv) {
  const { flags, positional, passthrough } = parseFlags(argv, 'bench');
  const cmdArgs = passthrough.length > 0 ? passthrough : positional;
  if (cmdArgs.length === 0) {
    console.error('Usage: kstack bench [--runs 5] [--warmup 1] [--save file.json] [--compare base.json] -- <cmd...>');
    return 2;
  }

  const res = runBench(cmdArgs, {
    runs: flags.runs || 5,
    warmup: flags.warmup ?? 1,
  });

  if (!res.ok) {
    console.error(`[kstack bench] FAIL: ${res.error}`);
    return 1;
  }

  let delta = null;
  if (flags.compare && existsSync(String(flags.compare))) {
    const base = JSON.parse(readFileSync(String(flags.compare), 'utf8'));
    if (base?.stats?.median > 0) {
      const diffMs = Number((res.stats.median - base.stats.median).toFixed(2));
      const pct = Number(((diffMs / base.stats.median) * 100).toFixed(1));
      delta = { baselineMedianMs: base.stats.median, diffMs, pct };
    }
  }

  if (flags.save) {
    writeFileSync(String(flags.save), JSON.stringify(res, null, 2) + '\n', 'utf8');
  }

  if (flags.json) {
    console.log(JSON.stringify({ ...res, delta }, null, 2));
    return 0;
  }

  const s = res.stats;
  console.log(`[kstack bench] ${s.count} runs (warmup ${res.warmup}) | cmd: ${res.command}`);
  console.log(`  median=${s.median}ms | p95=${s.p95}ms | min=${s.min}ms | max=${s.max}ms | stddev=${s.stddev}ms`);
  if (delta) {
    console.log(`  vs baseline (${delta.baselineMedianMs}ms): ${delta.diffMs >= 0 ? '+' : ''}${delta.diffMs}ms (${delta.pct}%)`);
  }
  return 0;
}
