# Delegation & Shared Worker Contract

Shared rules for delegated roles. Load role profiles (`role-explorer.md`, `role-implementer.md`, `role-reviewer.md`) only when spawning that role.

## When to Spawn
- Disjoint parallel edits, bulk codebase search, or Tier 2 independent diff review (1 pass; a 2nd pass needs a named unresolved finding).
- Never spawn for Tier 0 or single-file edits.
- **Fresh by default** on retries/fix rounds (original brief + delta). Reuse a worker only when live processes or uncommitted state are costly to move.

## Required Brief Inputs (Lead -> Worker)
State `role`, `mode` (`read-only | write`), `goal`, `allowed_files` (paths/globs or `none`), `verification_cmd`, and `stop_conditions`.

## Hard Boundaries
- **Read-only workers** must never edit repo files or write `.kstack/`. If the host cannot enforce read-only mechanically, state `read_only_unverified: true` and the Lead checks `git status` after return.
- **Lead owns correctness:** Validate every worker return with `kstack handoff check` (or manual file/command spot-check). Label unverified claims `unverified`.
- **Baseline test integrity:** Never weaken, skip, or delete baseline tests without explicit user approval (`kstack tamper` must pass).

## Compact Return Format (<=220 tokens; valid JSON or YAML)
```yaml
status: done | blocked | failed
mode: read-only | write
files: [path/a, path/b]
verification:
  cmd: "<exact command or none>"
  exit: 0
  counts: "<e.g. 32 passed, 0 failed>"
  git_head: "<short sha>"
  log_ref: "<.kstack/logs/... or none>"
findings: ["path:line — concrete observation (if any)"]
risks: ["open issue or none"]
```
