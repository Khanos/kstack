---
name: runtime-probes
description: Stress, fuzz, or chaos-test a real running surface to uncover edge-case failures missed by unit tests.
---

# Runtime Probes

Probe the real artifact under adverse conditions.

1. Define the target surface (CLI, HTTP endpoint, UI flow, worker) and failure invariants (no crashes, no data corruption, bounded latency).
2. Run targeted adversarial probes: malformed payloads, concurrent calls, restart/retry mid-flight, slow/failing dependencies.
3. Capture every failure as a deterministic repro command via `kstack verify` so it becomes a permanent regression test.
