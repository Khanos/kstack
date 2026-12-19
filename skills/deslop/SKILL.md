---
name: deslop
description: Audit and strip agent-introduced diff bloat (debug logs, type/lint evasions, empty catches, unused imports, comment bloat) using `kstack deslop`.
---

# Deslop

Deterministic first, LLM second.

1. Run `kstack deslop --fix --with-linter` (or pass `--staged` / `--base main`) to auto-strip safe mechanical slop and scan added lines.
2. Fix every remaining finding reported (`type-evasion`, `lint-suppression`, `empty-catch`, `unused-import`, `debug-log`, `commented-out-code`, `unresolved-marker`, `narrating-comment`, `high-comment-ratio`).
3. If `large-diff-file` fires, inspect only that file for unnecessary abstractions, one-caller wrappers, or unrelated edits.
4. Re-run `kstack deslop` until exit code `0`, then re-run `kstack verify`.
