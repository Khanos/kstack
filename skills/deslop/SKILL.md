---
name: deslop
description: Audit and strip agent-introduced diff bloat (debug logs, dead code, narrating comments, unnecessary abstractions) using `kstack deslop`.
---

# Deslop

Deterministic first, LLM second.

1. Run `kstack deslop` (or `kstack deslop --staged` / `--base main`).
2. Fix every mechanical finding it reports (debug logs, commented-out code, unresolved TODOs, narrating comments, trailing whitespace).
3. If `kstack deslop` flags `large-diff-file`, inspect only that file for unnecessary abstractions, one-caller wrappers, or unrelated edits.
4. Re-run `kstack deslop` until exit code `0`, then re-run `kstack verify`.
