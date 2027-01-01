# Playbook: Bug Fix

Be scientific. Every shipped line traces to runtime evidence. Smallest change the evidence justifies.

1. **Reproduced.** Trigger the defect on demand on the real surface and record the failing output via `kstack verify`.
2. **Root-caused.** Confirm one mechanism with runtime evidence (logs, probes, or git bisect). Do not guess. After 2 failed hypotheses, run `attack-the-premise`.
3. **Repaired.** Apply the minimal fix at the root cause (`architect` only if cross-file design forks remain). On shared code, run `kstack blast-radius`.
4. **Proven.** Re-run the exact failing repro and targeted/affected tests via `kstack verify` (failing-before, passing-after). Preserve baseline test assertions.
5. **Cleaned.** Run `kstack gate --tier 1` once before review/commit, fix remaining findings, and re-run `kstack verify` if code changed so `kstack state freshness` stays `fresh`.
6. **Landed.** Commit failing test + fix in verifiable units (mark `skipped --evidence "<reason>"` if endpoint stops before commits).

**Reply:** symptom, root cause, minimal fix, and verbatim before/after verification output.
