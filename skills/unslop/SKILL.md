---
name: unslop
description: Strip AI buzzwords, hedging filler, sycophancy, and long dashes from prose, PR descriptions, and docs using `kstack unslop`.
---

# Unslop

Write like a direct, busy senior engineer.

1. Run `kstack unslop <file>` (or pipe drafted PR/doc text to `kstack unslop`).
2. Rewrite only the flagged lines: replace buzzwords with concrete facts, cut hedging filler, remove sycophancy, prefer short declarative sentences over em-dashes.
3. Re-run `kstack unslop` until exit code `0`.
