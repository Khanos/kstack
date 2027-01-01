---
name: anyharness
description: Configure model tiering and multi-harness routing across Antigravity, Claude Code, Codex, and Cursor using `kstack setup`.
---

# Anyharness

Keep `kstack` portable across agent harnesses with explicit model tiering.

1. Run `kstack setup status` to inspect installed skill paths across Antigravity, Claude Code, Codex, and Cursor.
2. Map roles to model tiers per [delegation.md](../kstack-mode/references/delegation.md) and dedicated profiles (`role-explorer.md`, `role-implementer.md`, `role-reviewer.md`): frontier for Lead/architecture/review, fast for exploration/mechanical slices.
3. Wire hook guards using `kstack guard-bash --stdin --harness auto` (supports Claude Code, Codex, Antigravity, and Cursor).
4. Keep all skills harness-neutral (standard `SKILL.md` frontmatter + `kstack` CLI commands).
