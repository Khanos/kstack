# Playbook: Trace Forensics

Diagnose an already-captured profiling artifact (cpuprofile, heap snapshot, trace, flamegraph). Deliverable is a grounded diagnosis.

1. **Scoped.** Identify capture conditions (workload, duration, environment, sample rate) to avoid misreading artifacts.
2. **Attributed.** Separate self-time vs total-time, hot call stacks, GC/allocation pressure, and I/O waits (*Explain the number*).
3. **Cross-checked.** Map top hotspots directly to source file paths and line numbers.
4. **Recommended.** Rank the top 1–3 highest-leverage root causes and how to verify each fix with `kstack bench`.

**Reply:** hotspot breakdown, root-cause mechanism mapped to source files, and verification plan.
