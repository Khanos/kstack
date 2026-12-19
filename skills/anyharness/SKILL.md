---
name: anyharness
description: Configure model tiering and multi-harness routing across Antigravity, Claude Code, Codex, and Cursor using `kstack setup`.
---

# Anyharness

Keep `kstack` portable across agent harnesses with explicit model tiering.

1. Run `kstack setup status` to inspect installed skill paths across Antigravity, Claude Code, Codex, and Cursor.
2. Map roles to model tiers per [delegation.md](../kstack-mode/references/delegation.md): frontier for intake/architecture/review, fast for exploration/mechanical refactors/deslop.
3. Keep all skills harness-neutral (standard `SKILL.md` frontmatter + `kstack` CLI commands).
