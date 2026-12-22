---
name: deslop
description: Audit and strip agent-introduced diff bloat (debug logs, type/lint evasions, empty catches, unused imports, comment bloat) using `kstack deslop`.
---

# Deslop

Deterministic first, LLM second.

1. Preview added-line fixes with `kstack deslop --fix --dry-run`. Apply them with `kstack deslop --fix --with-linter` before staging. Use `--base main` for a branch diff. Run `kstack deslop --staged` separately to audit the index. Review any skipped lines before retrying.
2. Fix every remaining finding reported (`type-evasion`, `lint-suppression`, `empty-catch`, `unused-import`, `debug-log`, `commented-out-code`, `unresolved-marker`, `narrating-comment`, `high-comment-ratio`).
3. If `large-diff-file` fires, inspect only that file for unnecessary abstractions, one-caller wrappers, or unrelated edits.
4. Re-run `kstack deslop` until exit code `0`, then re-run `kstack verify`.
