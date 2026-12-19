---
name: create-verification-skill
description: Generate a project-local `verify-<app>` skill that drives the real app the way a user does.
---

# Create Verification Skill

Encode how to prove this project works into a reusable local skill.

1. Run `kstack repo-map` to discover entrypoints, dev servers, CLIs, and test commands.
2. Map the 3–7 core user journeys on the real surface (UI, API, CLI) and their exact pass/fail assertions.
3. Write `skills/verify-<app>/SKILL.md` with exact `kstack verify` commands and zero prose fluff.
4. Prove the new skill by running its commands end-to-end and validating frontmatter with `kstack audit-skills`.
