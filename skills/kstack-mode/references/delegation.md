# Delegation & Model Tiering

Protect the lead agent's context window by delegating bounded slices.

## When to Spawn a Subagent
- Parallel independent investigations or disjoint file edits.
- Bulk log/codebase reading that would bloat the main thread.
- Independent diff review on Tier 2 changes.
- Skip subagents for Tier 0 tasks or small single-file edits.

## Model Tiering
- **Frontier / high-reasoning model:** Intake (`attack-the-premise`, `interrogate`), `architect`, root-cause debugging, final review.
- **Fast / cheaper model:** Repo exploration, mechanical refactors, boilerplate tests, `kstack deslop` cleanups.

## Mandatory Return Contract (<=200 tokens)
Every subagent must return only:
1. `status`: `done | blocked | failed`
2. `files`: list of modified/inspected paths
3. `verification`: exact `kstack verify` command + exit code + 1-line summary
4. `risks`: open questions or edge cases (or `none`)

Write verbose logs to `.kstack/` or a temp file; never paste raw dumps back to the lead agent.
