---
name: no-prose
description: Audit agent-facing instructions and replace enforceable prose rules with deterministic scripts, linters, types, or hooks.
---

# No Prose

Every rule enforced by a script costs 0 tokens and never drifts.

1. Scan instruction files (`AGENTS.md`, `SKILL.md`, rules) for repeated "always remember to..." or "never do X" prose.
2. Classify each rule: can it be enforced by a linter, type, test, git hook, or `kstack` CLI subcommand?
3. Replace enforceable prose with code, then delete the redundant sentences and verify with `kstack audit-skills`.
