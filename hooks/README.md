# Deterministic Hooks

Wire `kstack` into your git or agent lifecycle hooks so verification and slop checks run deterministically instead of relying on prompt memory.

## Git pre-commit
```bash
cp hooks/pre-commit-verify.sh .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```

## Claude Code / Cursor Stop or PostToolUse Hook
Run `kstack deslop --warn` after edits or `kstack verify -- npm test` before completion to get compact, token-filtered pass/fail gates.

## Optional staged secret check

To enable the Gitleaks pilot, replace the native deslop command in your local pre-commit hook with the following command. This keeps the native checks and suppresses source snippets on the same invocation.

```bash
kstack deslop --staged --secret-scan
```

Use `--require-tool gitleaks@8.30.1` in place of `--secret-scan` to pin the tested version. A missing scanner or execution failure exits 2. A finding exits 1. Review the rule, file and line locally. Keep `--warn` out of a blocking hook.
