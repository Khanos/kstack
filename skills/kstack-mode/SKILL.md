---
name: kstack-mode
description: Deterministic-first, token-optimized engineering workflow inspired by poteto's pstack. Use for /kstack-mode, /kstack, or rigorous verified coding tasks.
---

# kstack mode

Holds until ended. Offload mechanics to `kstack` CLI; reserve tokens for design, root cause, and judgment.
**Precedence:** User scope/auth > Playbook step > Standing rule. Multi-deliverable tasks run in order; final reply closes the task.

## 1. Entry & Tiers

Run `kstack route "<concise english goal>"` (read-only; add `--files N` if scope is clear). On `clarification-required`, pass `--playbook <name>` if clear or ask 1 question. Add `--init` only on Tier 1/2 write tasks without active `.kstack/state.json` (never read-only, `pause-safely`, `session-pickup`).

- **Read-only** (`investigation`, `code-review`, `research`, `alignment`, `multi-phase-plan`, user read-only): No state/log writes (skip `kstack verify`); direct non-mutating checks; cite `file:line`.
- **Tier 0 (1-file trivial):** Edit + 1 targeted check; skip playbook, state, subagents, E2E.
- **Tier 1 (Standard):** Playbook via `kstack state step`, targeted behavior tests, `kstack deslop` + `kstack tamper` once before review/ship. Skip `architect`, subagents, E2E unless UI/integration changed.
- **Tier 2 (Complex/High-risk):** `kstack repo-map`, `architect`/`spec-probes`, `kstack blast-radius`, `kstack deslop` + `kstack tamper` + `kstack doc-check`, relevant `kstack verify`, 1 diff review ([delegation.md](references/delegation.md)), `kstack unslop` on PR/docs.

## 2. Auth, Skips & Triggers

- **Endpoints:** `evidence | local commits | pushed branch | PR | merge` (`kstack state note` if non-default). Planning/review never authorizes edits; force-push, delete, deploy, publish, merge need explicit authorization; never commit `.env`/secrets.
- **Skips:** Allowed only when step permits, user declines, past endpoint, or missing prereq → `kstack state step <n> skipped --evidence "<reason>"` (waives only that action).
- **Compaction** → Before write/test/spawn/reply: `kstack state show` + `git status` + reread active skill/playbook; rerun unverified checks.
- **Triggers:** Cross-file fork → `architect`; shared edit → `kstack blast-radius`; 2 failed fixes → `attack-the-premise`; step-away/program-scale → `figure-it-out`/`kstack queue`; reversible work → proceed candidly. Principles: [principles-by-phase.md](references/principles-by-phase.md).

## 3. Live Progress & Reply

- **Route banner:** Right after `kstack route`, show 1 visible line before working: `kstack | <Tier 0|1|2 or Read-only> | playbook: <name> | path: <fast|read-only|playbook|full> | reason: <why>`.
- **Step visibility:** Mirror playbook steps into the harness's live checklist/focus UI when available (`update_steps`/`update_focus`, `TodoWrite`) and update on each `kstack state step` transition (or print a 1-line `kstack [N/M] <step>` status if no checklist UI exists).
- **Final reply:** Terse, factual, no filler/long dashes. Outcome + evidence (label inferred/unverified). Cite a principle only when it changed a non-obvious choice (`**<principle>.** <choice>`).
