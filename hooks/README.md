# Deterministic Hooks

Wire `kstack` into your git or agent lifecycle hooks so verification, slop, tamper, doc, and hook-bypass checks run deterministically instead of relying on prompt memory.

## Git pre-commit
```bash
cp hooks/pre-commit-verify.sh .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```

Runs `kstack deslop --staged`, `kstack tamper --staged`, and `kstack doc-check --staged --secrets` on every commit (plus `kstack verify -- $KSTACK_VERIFY_CMD` when set).

## Claude Code / Codex PreToolUse Hook (Hook-Bypass Guard)
Flag `git commit --no-verify`, `git commit -n`, `git push --no-verify`, and `core.hooksPath` overrides in shell tool calls without blocking the turn:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [{ "type": "command", "command": "kstack guard-bash --stdin" }]
      }
    ]
  }
}
```

## Claude Code / Cursor Stop or PostToolUse Hook
Run `kstack deslop --warn`, `kstack tamper --warn`, or `kstack verify -- npm test` before completion to get compact, token-filtered pass/fail gates.

## Optional staged secret check (Gitleaks)

To enable the Gitleaks pilot in addition to native checks, replace `kstack deslop --staged` with:

```bash
kstack deslop --staged --secret-scan
```

Use `--require-tool gitleaks@8.30.1` in place of `--secret-scan` to pin the tested version. A missing scanner or execution failure exits 2. A finding exits 1. Review the rule, file and line locally. Keep `--warn` out of a blocking hook.
