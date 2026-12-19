# Playbook: Bug Fix

Be scientific. Every shipped line traces to runtime evidence. Smallest change the evidence justifies.

1. **Reproduced.** Trigger the defect on demand on the real surface and record the failing output via `kstack verify`.
2. **Root-caused.** Confirm one mechanism with runtime evidence (logs, probes, or git bisect). Do not guess. After 2 failed hypotheses, run `attack-the-premise`.
3. **Repaired.** Apply the minimal fix at the root cause (run `architect` only if cross-file design choices remain). Check callers of shared code.
4. **Proven.** Re-run the exact failing repro and existing tests via `kstack verify`. Failing-before, passing-after.
5. **Cleaned.** Run `kstack deslop` on the diff and fix any mechanical slop or leftover debug code.
6. **Landed.** Commit failing test + fix in verifiable units (or skip if no commit requested).

**Reply:** symptom, root cause, minimal fix, and verbatim `kstack verify` before/after evidence.
