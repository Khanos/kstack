# kstack

Deterministic-first, token-optimized engineering workflows for AI coding agents. Evolved from [poteto's `pstack`](https://github.com/cursor/plugins/tree/main/plugins/pstack) and [`mdsmithaustin/pstack`](https://github.com/mdsmithaustin/pstack) with full parity across all 25 playbooks, 24 principles, and 45 skills.

Works across **Antigravity, Claude Code, Codex, and Cursor** via the standard `SKILL.md` format + a zero-dependency Node.js CLI (`kstack`).

## Why `kstack`?

1. **17 deterministic CLI engines replace LLM willpower:** Routing, state tracking, pause/resume, diff slop linting, prose linting, test output filtering, blast-radius scanning, worktree pruning, PR status snapshots, benchmarking, spec coverage checks, autopilot queues, trigger evals, and skill CI run locally in milliseconds.
2. **Complexity Triage Gate (`Tier 0 / 1 / 2`):** Trivial 1-file fixes skip playbook ceremony completely; complex or high-risk tasks get full `kstack-mode` rigor.
3. **Phase-gated principles & terse skills:** All 24 principles load only for the active phase (Intake, Design, Build, Verify, Ship) instead of paying for all rules on every turn.
4. **Strict subagent contracts & model tiering:** Subagents return bounded summaries (`<=200` tokens) and route mechanical work to faster models.

## Requirements

- Node.js `>= 20` (zero external npm dependencies)
- `git` (and `gh` for `kstack pr-status`)

## Quick Start

```bash
# Link the CLI globally from your local clone
npm link

# Check detected agent harness skill directories
kstack setup status

# Symlink all kstack skills into Antigravity, Claude Code, Codex, and Cursor
kstack setup install --target all --apply
```

Then invoke `/kstack-mode <your goal>` in any supported agent.

## CLI Reference (17 Deterministic Engines)

| Command | Purpose |
| :--- | :--- |
| `kstack triage "<goal>" [--files N] [--tier 0\|1\|2]` | Classify task into Tier 0 (fast path), Tier 1 (standard), or Tier 2 (full rigor). |
| `kstack route "<goal>" [--playbook name] [--init]` | Match 1 of 25 playbooks, extract steps, and optionally initialize `.kstack/state.json`. |
| `kstack state <show\|init\|step\|note\|pause\|reset>` | Persist, pause, and resume playbook progress in `.kstack/state.json` (~100 tokens). |
| `kstack repo-map [--max-files 50] [--symbols]` | Compact structural snapshot (git state, stack, scripts, files, symbols) in ~300–500 tokens. |
| `kstack verify [--max-lines 40] -- <cmd...>` | Run command, gate exit code, strip passing noise, save raw log to `.kstack/last-verify.log`. |
| `kstack deslop [--staged] [--base HEAD] [--warn]` | Lint added diff lines for debug logs, commented-out code, TODOs, narrating comments, and conflicts. |
| `kstack unslop <file\|--text "..."> [--warn]` | Lint prose/PR descriptions for AI buzzwords, hedging filler, sycophancy, and em-dash overuse. |
| `kstack blast-radius [--base main] [--files a,b]` | Deterministically map callers, dependents, risk level, and impacted tests. |
| `kstack bench [--runs 5] [--warmup 1] -- <cmd...>` | Repeatable benchmark runner with median, p95, min, max, stddev, and baseline comparison. |
| `kstack spec-check <spec.md\|rows.tsv> [--tests dir]` | Verify spec requirement coverage against test files and report `[GAP]` items. |
| `kstack worktree <audit\|prune> [--base main] [--apply]` | Classify worktrees (`safe-to-prune`, `dirty-keep`, `unmerged-active`) and safely prune. |
| `kstack pr-status [pr-number]` | Compact ~150-token PR mergeability, failing checks, and review status snapshot via `gh`. |
| `kstack queue <show\|add\|update\|next\|reset>` | Persistent `.kstack/queue.json` state machine for `autopilot-full` and `autopilot-stack`. |
| `kstack eval [cases.json]` | Run deterministic trigger/routing evaluation across all 25 playbooks. |
| `kstack audit-skills [--compare <upstream-dir>]` | Validate `SKILL.md` frontmatter and measure token footprint vs upstream `pstack`. |
| `kstack skill-ci [--max-tokens 700]` | Full CI check: frontmatter, token budgets, internal markdown links, and trigger evals. |
| `kstack setup <status\|install> [--target all] [--apply]` | Inspect and symlink skills across Antigravity, Claude Code, Codex, and Cursor. |

All commands support `--json` for structured machine output.

## Coverage

- **25/25 Playbooks** in `skills/kstack-mode/playbooks/`: `alignment`, `authoring-a-skill`, `autonomous-run`, `autopilot-full`, `autopilot-stack`, `babysit`, `bug-fix`, `code-review`, `eval`, `feature`, `hillclimb`, `investigation`, `multi-phase-plan`, `opening-a-pr`, `pause-safely`, `perf-issue`, `prototype`, `refactoring`, `research`, `runtime-forensics`, `session-pickup`, `shipping`, `trace-forensics`, `visual-parity`, `worktree-cleanup`.
- **24/24 Principles** phase-gated in `skills/kstack-mode/references/principles-by-phase.md`.
- **45 Standalone & Core Skills** in `skills/`.

## Testing & CI

```bash
npm run ci
npm run audit:tokens
```

## License & Attribution

MIT License. See [LICENSE](LICENSE) and [CREDITS.md](CREDITS.md) for upstream attribution to Lauren Tan (`@poteto`).
