---
name: pr-recap
description: Generate a concise, evidence-backed reviewer recap of a PR using `kstack pr-status` and `kstack blast-radius`.
---

# PR Recap

Give reviewers a fast, honest summary of what changed and how it was proven.

1. Run `kstack pr-status` and `kstack blast-radius --base main`.
2. Structure the recap as: **Why** (1-2 sentences), **What changed** (grouped by module), **Risk / Blast radius**, **Verification proof**, and **Where to focus review**.
3. Lint the recap text with `kstack unslop` before posting.
