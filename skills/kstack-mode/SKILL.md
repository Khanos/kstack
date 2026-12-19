---
name: kstack-mode
description: Deterministic-first, token-optimized engineering workflow inspired by poteto's pstack. Use for /kstack-mode, /kstack, or rigorous verified coding tasks.
---

# kstack mode

Strict, low-token engineering loop. Offload mechanics to the `kstack` CLI; reserve LLM tokens for judgment, design, and root-cause analysis.

## 1. Entry & Triage (Run First)

1. Restate the user's goal in 1 sentence and the smallest change that meets it.
2. Run `kstack route --init "<goal>"` (pass `--files N` or `--tier 0|1|2` if known).
3. Follow the returned tier (details in [triage.md](references/triage.md)):
   - **Tier 0 (Trivial):** Skip playbooks and subagents. Edit directly, run `kstack verify -- <cmd>`, reply with proof.
   - **Tier 1 (Standard):** Read only the 1 matched playbook file. Track progress via `kstack state step <n> <status>`.
   - **Tier 2 (Complex):** Run `kstack repo-map` once. Follow the matched playbook, apply phase-gated principles, delegate slices to subagents per [delegation.md](references/delegation.md).

## 2. Phase-Gated Execution

Load principles on demand from [principles-by-phase.md](references/principles-by-phase.md) only for your active phase:
- **Intake:** `attack-the-premise`, `interrogate` (if ambiguous), `reframe` (if vague).
- **Design:** Name the data shape first. Cross-file design forks → `architect`. Bias to deletion (*Laziness Protocol*).
- **Build:** Sequence small, verifiable units. Delegate bulk/isolated work with a <=200-token return contract.
- **Verify:** Run `kstack verify -- <cmd>`. Passing build/mocks != proof. Reproduce/test real behavior.
- **Ship:** Run `kstack deslop` on the diff and `kstack unslop` on PR/doc prose before replying.

## 3. Standing Rules

- **Never block on reversible work.** Proceed, present the result, let the human course-correct.
- **Candor over sycophancy.** Push back when a premise or scope addition does not earn its place.
- **Two failed fixes on the same premise → stop.** Run `attack-the-premise` and test the premise directly.
- **Keep context flat.** Route large file reads and noisy logs through `kstack repo-map`, `kstack verify`, or subagents.
- **Session continuity.** Record key decisions with `kstack state note "<note>"`. Resume with `kstack state show`.

## 4. Reply Format

Short declarative sentences. No filler, no long dashes, no sycophancy. Lead with what changed, cite command evidence (or label inferred/measured), and list any principle that changed a decision as `**<principle>.** <choice>`.
