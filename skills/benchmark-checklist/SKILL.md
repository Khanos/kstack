---
name: benchmark-checklist
description: Vet any measured performance number for repeatability, warmups, variance, and true bottlenecks using `kstack bench`.
---

# Benchmark Checklist

Never report or act on an unvetted number (*Explain the number*).

1. Run measurements via `kstack bench --runs 5 --warmup 1 -- <cmd>` (save baseline with `--save` and compare with `--compare`).
2. Check variance (`stddev`): if noisy, isolate background load or increase `--runs`.
3. Verify you are measuring the actual target workload (not startup overhead, cache hits, or dead-code elimination).
4. State the exact command, hardware/environment context, median, p95, and limiting factor.
