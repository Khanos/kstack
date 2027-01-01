# Deterministic Hooks

Wire `kstack` into your git or agent lifecycle hooks so verification, slop, tamper, doc, and hook-bypass checks run deterministically instead of relying on prompt memory.

## Git pre-commit
```bash
cp hooks/pre-commit-verify.sh .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```

Runs `kstack gate --staged --tier 2` (single-pass blast-radius, deslop, tamper, and doc-check with native secret scanning) on every commit, plus `kstack verify -- $KSTACK_VERIFY_CMD` when set.

## Multi-Harness PreToolUse Hook (Hook-Bypass Guard)

`kstack guard-bash --stdin --harness auto` auto-detects Claude Code, Codex CLI, Antigravity, and Cursor payloads. Add `--block` to deny bypass commands instead of asking/warning.

### Claude Code (`.claude/settings.json`) / Codex CLI (`~/.codex/hooks.json`)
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

### Antigravity (`.agents/hooks.json`)
Emits strict camelCase protojson (`{ "decision": "allow|ask|deny", "reason": "..." }`):
```json
{
  "kstack-guard-bash": {
    "PreToolUse": [
      {
        "matcher": "run_command",
        "hooks": [{ "type": "command", "command": "kstack guard-bash --stdin --harness antigravity" }]
      }
    ]
  }
}
```

### Cursor (`.cursor/hooks.json`)
Emits `{ "permission": "allow|ask|deny", "userMessage": "...", "agentMessage": "..." }`:
```json
{
  "version": 1,
  "hooks": {
    "beforeShellExecution": [
      { "command": "kstack guard-bash --stdin --harness cursor" }
    ]
  }
}
```

## Stop / PostToolUse Gate
Run `kstack gate --tier 1 --warn` or `kstack verify --no-log -- npm test` to get compact, token-filtered pass/fail gates without mutating `.kstack/`.

## Optional staged secret check (Gitleaks)

To enable the Gitleaks pilot in addition to native checks:

```bash
kstack deslop --staged --secret-scan
```

Use `--require-tool gitleaks@8.30.1` in place of `--secret-scan` to pin the tested version. Missing scanners or execution failures exit 2. Findings exit 1. Keep `--warn` out of blocking hooks.
