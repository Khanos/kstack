# Delegation & Verification

Protect lead context with bounded slices.

## When to Spawn
- Parallel disjoint edits, independent investigations, bulk reads, or Tier 2 independent diff review (1 pass; a 2nd pass needs a named unresolved concern).
- Skip for Tier 0 or single-file edits.
- **Fresh by default** on retries/fix rounds (pass original brief + later directives). Reuse an existing subagent only when live processes or uncommitted state are costly to move.

## Model Tiering
- **Frontier:** Intake (`attack-the-premise`, `interrogate`), `architect`, root-cause debugging, diff review.
- **Fast:** Repo exploration, mechanical refactors, boilerplate tests, `kstack deslop` fixes.

## Read-Only & Verification Rules
- **Read-only delegates** return findings in messages only (no log/state files). If the tool cannot enforce read-only, state `Read-only enforcement was not verified.` and check for writes afterward.
- **Lead owns the result:** Verify subagent claims against actual files/commands before relaying (flag any unverified claim).
- **Preserve baseline tests:** Compare test identities, assertions, and skips against start commit; never silently weaken or drop earlier checks (report unavailable baselines as unverified).

## Return Contract (<=200 tokens)
1. `status`: `done | blocked | failed`
2. `files`: modified/inspected paths
3. `verification`: exact command + exit code + 1-line summary
4. `risks`: open issues or `none`
