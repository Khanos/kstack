---
name: maintain-verification-skill
description: Keep a project-local `verify-<app>` skill accurate as routes, CLI flags, and features evolve.
---

# Maintain Verification Skill

Verification skills rot when features change. Keep them honest.

1. Run `kstack blast-radius --base main` and compare recent changes against `verify-<app>/SKILL.md`.
2. Execute each documented verification command through `kstack verify` to catch broken or stale checks.
3. Delete obsolete flows, add checks for new user journeys, and verify with `kstack audit-skills`.
