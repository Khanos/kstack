# Playbook: Perf Issue

Never optimize blind. Measure, explain the bottleneck, optimize, and prove the delta.

1. **Baselined.** Capture a reproducible baseline measurement via `kstack bench --runs 5 --warmup 1 --save .kstack/bench-base.json -- <cmd>` (or `kstack verify --no-log` for read-only profiling) and record the exact command and number.
2. **Explained.** Profile or instrument to confirm what actually limits the number (*Explain the number*). Rule out measurement artifacts.
3. **Optimized.** Apply the smallest targeted change to the proven bottleneck.
4. **Compared.** Re-run `kstack bench --compare .kstack/bench-base.json -- <cmd>` and verify correctness tests still pass via `kstack verify`.
5. **Cleaned.** Run `kstack deslop` to remove profiling instrumentation.

**Reply:** baseline vs. after numbers, exact command, what limited performance, and verification proof.
