---
name: correct
description: Find mistakes agents keep repeating in a repository and make each one impossible via types, linters, tests, or hooks.
---

# Correct

Don't scold the agent in prose; close the failure mode permanently.

1. Name the recurring mistake and trace why it slipped through (missing type, missing test, missing lint rule, or unclear API).
2. Implement the cheapest structural guard (type constraint, linter rule, pre-commit hook, or `kstack verify` check) that fails fast on recurrence.
3. Prove the guard catches the mistake before closing.
