---
name: setup-kstack
description: Install and verify kstack skills and CLI across Antigravity, Claude Code, Codex, and Cursor using `kstack setup`.
---

# Setup kstack

1. Run `kstack setup status` to inspect detected harness skill directories.
2. Preview links with `kstack setup install --target all` (dry-run), then apply with `kstack setup install --target all --apply`.
3. Run `kstack skill-ci` to verify all skills, playbooks, links, and routing triggers are green.
