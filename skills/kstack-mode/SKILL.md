---
name: kstack-mode
description: Deterministic-first, token-optimized workflow for /kstack-mode or rigorous verified coding.
---

# kstack-mode

Offload mechanics to `kstack` CLI; reserve tokens for design, root cause, and judgment.
**Precedence:** User scope/auth > Playbook step > Standing rules.
- **Endpoints:** `evidence | local commits | pushed branch | PR | merge` (default `evidence`; `kstack state note` if non-default on write tasks).
- **Auth:** Planning/review never authorizes edits. Force-push, delete, deploy, publish, and merge require explicit user authorization. Never commit `.env`/secrets.

## 1. Entry & Paths

Run `kstack route "<concise goal>"` (`--files N` if known).
- On `clarification-required`, pass `--playbook <name>` or ask 1 question and stop.
- Add `--init` **only** on Tier 1/2 write tasks without `.kstack/state.json` (never read-only, `pause-safely`, `session-pickup`).
- Emit 1 line first: `kstack | <Tier 0|1|2|Read-only> | playbook: <name> | path: <fast|read-only|playbook|full> | reason: <why>`

- **Read-only** (`investigation`, `code-review`, `research`, `alignment`, `multi-phase-plan`, user read-only): Zero file/`.kstack/` writes. Use `context --read-only`, `gate --read-only`, `verify --no-log`. Cite `file:line`.
- **Tier 0 (1-file trivial):** Skip playbook, state, subagents. Minimal edit + 1 check (`verify --no-log`).
- **Tier 1 (Standard):** Track playbook via `state step`. Behavior tests (`verify`) + `gate --tier 1` once.
- **Tier 2 (High-risk):** `context`, `architect`/`spec-probes`, disjoint slices ([delegation.md](references/delegation.md)), `verify` + `gate --tier 2`, 1 independent review ([role-reviewer.md](references/role-reviewer.md)), `unslop` on PR/docs.

## 2. Checks, Stop & Recovery

- Mirror transitions in harness checklist UI (`update_steps`/`TodoWrite`) when available.
- Proof requires `kstack state freshness` = `fresh` (re-run `verify` after post-test edits, including `deslop --fix`). Partial/`unknown` evidence never passes.
- Allowed skip: `kstack state step <n> skipped --evidence "<reason>"`.
- **2 failed fixes on same premise:** Stop; run `attack-the-premise` before a 3rd patch.
- **Compaction:** Run `kstack state show --context`, reread active playbook, rerun unverified checks.
- **Principles:** [principles-by-phase.md](references/principles-by-phase.md).

## 3. Reply

Terse, factual, zero filler/em-dashes:
1. **Outcome** — change or decision.
2. **Verification** — command, exit code, counts, freshness (label inferred/unverified).
3. **Risks / Next** — `none` or blockers (cite principle only when it changed a choice: `**<principle>.** <choice>`).
