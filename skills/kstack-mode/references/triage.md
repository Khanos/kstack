# Complexity Triage Gate

Run `kstack triage "<goal>" [--files N]` before loading playbooks.

- **Tier 0 (Trivial):** 1 file, obvious change (typo, copy, rename, lint fix). Skip playbooks and subagents. Edit + `kstack verify` + concise reply.
- **Tier 1 (Standard):** Localized bug fix, small feature, targeted refactor. Load 1 playbook via `kstack route --init`, track steps in `.kstack/state.json`, gate on `kstack verify` + `kstack deslop`.
- **Tier 2 (Complex / High-Risk):** >=5 files, architecture/schema/auth/security/concurrency/perf, or ambiguous requirements. Run `kstack repo-map`, full intake (`attack-the-premise` / `interrogate`), `architect`, subagents with <=200-token contract, and full runtime proof.
