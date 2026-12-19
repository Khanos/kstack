# Deterministic Hooks

Wire `kstack` into your git or agent lifecycle hooks so verification and slop checks run deterministically instead of relying on prompt memory.

## Git pre-commit
```bash
cp hooks/pre-commit-verify.sh .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```

## Claude Code / Cursor Stop or PostToolUse Hook
Run `kstack deslop --warn` after edits or `kstack verify -- npm test` before completion to get compact, token-filtered pass/fail gates.
