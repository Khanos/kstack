<p align="center">
  <img src="docs/assets/kstack-banner.jpg" alt="kstack — Deterministic-first workflows for AI coding agents" width="100%" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/Dependencies-0-14b8a6?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/CLI_Engines-28-f59e0b?style=flat-square" alt="28 CLI Engines" />
  <img src="https://img.shields.io/badge/Playbooks-25%2F25-6366f1?style=flat-square" alt="25 Playbooks" />
  <img src="https://img.shields.io/badge/Token_Savings-91.8%25-10b981?style=flat-square" alt="91.8% Token Savings" />
  <img src="https://img.shields.io/badge/License-MIT-94a3b8?style=flat-square" alt="MIT License" />
</p>

# kstack

**Deterministic-first, token-thrifty engineering workflows for AI coding agents.**

`kstack` is an evolved, script-backed sibling of [Lauren Tan's (`@poteto`) `pstack`](https://github.com/cursor/plugins/tree/main/plugins/pstack) and [`mdsmithaustin/pstack`](https://github.com/mdsmithaustin/pstack). It keeps 100% of the engineering rigor (all **25 playbooks**, **24 principles**, and **45 skills**), works across **Antigravity, Claude Code, Codex, and Cursor**, and replaces prompt-based willpower with **28 fast, zero-dependency Node.js CLI engines**.

> **The short version:** Stop paying an LLM 168,000 tokens of Markdown to *hope* it remembers to run tests, check its own diff, and stay on track. Let deterministic scripts handle the mechanics, and save your model's brainpower for architecture, debugging, and judgment.

---

## Why `kstack`?

Left unsupervised, coding agents have a talent for producing "slop": leaving `console.log("HERE 2")` in production, tossing `as any` at TypeScript errors, dumping 800 lines of passing test output into your context window, and running a 9-step ceremony just to fix a typo in a README.

`kstack` fixes that with four ideas:

1. **Scripts over willpower:** Routing, state checkpoints, test output filtering, diff slop linting, prose linting, blast-radius scanning, benchmarking, worktree cleanup, and PR status checks all run locally in milliseconds.
2. **Complexity Triage Gate (`Tier 0 / 1 / 2`):** A 1-line typo fix skips the playbook ceremony completely. A risky auth refactor gets the full engineering treatment.
3. **Phase-gated principles:** All 24 engineering principles are preserved, but only the ones for your *active phase* (Intake, Design, Build, Verify, Ship) load into context.
4. **Tiny footprint, huge savings:** Full parity with upstream `pstack` in **91.8% fewer tokens**.

| Metric | Upstream `pstack` | `kstack` | Delta |
| :--- | ---: | ---: | ---: |
| **Playbooks** | 25 | **25** | 100% parity |
| **Principles** | 24 | **24** (phase-gated) | 100% parity |
| **Deterministic CLI engines** | Python CI helpers | **28 Node.js engines** | Zero deps |
| **Total skill/playbook footprint** | ~168,623 tokens | **~13,833 tokens** | **-91.8% (~155k saved)** |

---

## How It Works

### 1. From Prompt to Action (The Triage & Routing Flow)

```mermaid
flowchart LR
    U["Your Goal<br/>/kstack-mode ..."] --> R["kstack route --init<br/>(Deterministic Router)"]
    R --> T{"Complexity Triage"}

    T -->|"Tier 0: Trivial<br/>(typo, 1-file tweak)"| F["Fast Path<br/>Edit directly"]
    F --> V0["kstack verify"]

    T -->|"Tier 1: Standard<br/>(bug fix, small feature)"| P1["Load 1 Playbook<br/>Track in .kstack/state.json"]
    P1 --> V1["kstack verify + deslop"]

    T -->|"Tier 2: Complex<br/>(auth, perf, >=5 files)"| P2["kstack repo-map +<br/>Intake & Architect"]
    P2 --> S["Subagents<br/>(<=200 token contract)"]
    S --> V2["verify + deslop +<br/>blast-radius + unslop"]

    V0 --> D["Ship with Proof"]
    V1 --> D
    V2 --> D
```

### 2. The Deterministic Quality Gate (Before Anything Ships)

```mermaid
flowchart TD
    A["Code Changes Ready"] --> B["kstack blast-radius<br/>Find callers & impacted tests"]
    B --> C["kstack deslop --fix --with-linter<br/>Auto-fix whitespace/debugger + flag cheat codes"]
    C -->|"Issues found"| C1["Fix flagged lines only"] --> C
    C -->|"CLEAN (exit 0)"| D["kstack verify -- npm test<br/>Strip passing noise, gate on exit code"]
    D -->|"FAIL (exit != 0)"| D1["Inspect failure lines<br/>(2 fails -> attack-the-premise)"] --> D
    D -->|"PASS (exit 0)"| E["kstack unslop PR.md<br/>Cut buzzwords & filler"]
    E --> F["Ready to Commit / Open PR"]
```

---

## Quick Start

Requires **Node.js `>= 20`** and **`git`** (plus `gh` if you use `kstack pr-status`). Zero `npm install` needed.

```bash
# 1. Clone and link the CLI globally
git clone https://github.com/khanos/kstack.git
cd kstack
npm link

# 2. Check which agent harnesses are detected on your machine
kstack setup status

# 3. Preview skill symlinks (dry-run), then install
kstack setup install --target all
kstack setup install --target all --apply

# 4. Run the built-in self-check (frontmatter, links, token budgets, 26 trigger evals, 18 tests)
npm run ci
```

Now open **Antigravity, Claude Code, Codex, or Cursor** and type:

```text
/kstack-mode <what you want to build, fix, or investigate>
```

---

## Real-World Use Cases & Examples

### Use Case 1: The 3-Line Typo Fix (Zero Ceremony)
Don't summon an architecture committee to fix a spelling mistake.

```bash
$ kstack route "Fix typo in README"
Playbook: bug-fix (Tier 0 — Trivial (Fast Path))
Fast path active: Tier 0 skips full playbook ceremony. Edit + run `kstack verify`.
```

The agent edits the file, runs one check, and gets out of your way.

---

### Use Case 2: Hunting a Sneaky Bug Without Guessing
You tell your agent: `"/kstack-mode Users get randomly logged out after 10 minutes"`

1. **Route & lock state:**
   ```bash
   $ kstack route --init "Users get randomly logged out after 10 minutes"
   Playbook: bug-fix (Tier 1 — Standard)
   Steps:
     1. [ ] Reproduced — Trigger the defect on demand on the real surface...
     2. [ ] Root-caused — Confirm one mechanism with runtime evidence...
     3. [ ] Repaired — Apply the minimal fix at the root cause...
     4. [ ] Proven — Re-run the exact failing repro and existing tests...
     5. [ ] Cleaned — Run `kstack deslop` on the diff...
     6. [ ] Landed — Commit failing test + fix in verifiable units...
   State initialized at .kstack/state.json
   ```
2. **Run tests without flooding context:**
   ```bash
   $ kstack verify -- npm test
   [kstack verify] PASS (exit 0) | 512ms | cmd: npm test
   [tokens] raw~1840 -> filtered~47 (saved ~1793 tokens; full log: .kstack/last-verify.log)
   ---
   ℹ tests 18 | pass 18 | fail 0
   ```
   If the agent tries two fixes based on the same wrong guess, `attack-the-premise` forces it to stop patching and test its assumption directly.

---

### Use Case 3: Busting AI Slop Before Code Review
Before opening a PR, let deterministic scripts catch the shortcuts LLMs love to sneak in:

```bash
# 1. See what outside your diff might break
$ kstack blast-radius --base main
[kstack blast-radius] risk=MEDIUM | changed=1 | dependents=4 | tests=2
  lib/triage.mjs -> 4 caller(s): bin/kstack.mjs, lib/eval.mjs, lib/route.mjs, test/kstack.test.mjs
  tests to run: test/kstack.test.mjs

# 2. Auto-fix trailing whitespace/debugger, then flag type/lint evasions, empty catches, unused imports, & comment bloat
$ kstack deslop --base main --fix --with-linter
[kstack deslop] Found 3 issue(s) across 1 file(s):
  src/auth.ts:14 [type-evasion] TypeScript safety evasion (any / @ts-ignore / @ts-nocheck)
    > const payload = token as any;
  src/auth.ts:29 [empty-catch] Empty catch block silently swallows errors
    > } catch (e) {}
  src/auth.ts:3 [unused-import] Unused added import(s): formatDate
    > import { verifyToken, formatDate } from './utils.ts';

# 3. Clean up your PR description so it sounds like a human wrote it
$ kstack unslop PR.md
[kstack unslop] CLEAN.
```

---

### Use Case 4: Closing Your Laptop at 6 PM and Resuming Tomorrow in ~100 Tokens
No more scrolling through 400 messages trying to remember what the agent was doing yesterday.

```bash
# End of day
$ kstack state pause --reason "Waiting on staging API key" --next "Run integration test on step 4"

# Next morning (costs ~100 tokens to restore full working context)
$ kstack state show
kstack | playbook=bug-fix | tier=2 | start=3cefb7a (fix/token-refresh)
goal: Fix concurrent token refresh logout
steps:
  1. [x] Reproduced [repro failed with 401]
  2. [x] Root-caused [double refresh invalidates first token]
  3. [x] Repaired [added single-flight lock]
  4. [>] Proven
paused: Waiting on staging API key @ 3cefb7a (dirty=0) | next: Run integration test on step 4
```

---

### Use Case 5: Running a Multi-PR Stack & Cleaning Up Worktrees
Managing parallel feature branches or overnight autopilot queues:

```bash
# Track a stack of PRs
$ kstack queue add "PR 1: Add rate limiter core" --playbook feature --mode stack
$ kstack queue add "PR 2: Wire HTTP middleware" --playbook feature --depends-on Q1
$ kstack queue ready
$ kstack queue show

# Check CI & review threads in ~150 tokens
$ kstack pr-status

# Reclaim disk space safely after merging
$ kstack worktree audit
$ kstack worktree prune --apply
```

---

## CLI Reference (All 28 Engines)

Every command supports `--json` for structured machine output.

- Boolean flags default to false. Use `--apply`, `--apply=true` or `--apply=1` to enable one. Use `--apply=false` or `--apply=0` to disable it. A bare boolean leaves the next argument positional.
- String and integer flags accept `--name value` or `--name=value`. Use the equals form for values beginning with a dash.
- Unknown flags, duplicate flags and invalid values exit with code 2 before the command runs.
- Put child commands after `--` in `verify` and `bench`. For example, `kstack verify -- npm test -- --watch=false` forwards every child argument unchanged.

### Core Workflow
| Command | What It Does |
| :--- | :--- |
| `kstack triage "<goal>" [--files N] [--tier 0\|1\|2]` | Classifies a task into Tier 0 (fast path), Tier 1 (standard), or Tier 2 (full rigor). |
| `kstack route "<goal>" [--playbook name] [--init]` | Matches 1 of 25 playbooks, parses steps, and optionally writes `.kstack/state.json`. |
| `kstack state <show\|init\|step\|note\|pause\|freshness\|reset>` | Manages playbook progress, freshness checks, active workers (`--live`), compact context (`--context`), decisions, and pause cards in `.kstack/state.json`. |
| `kstack progress [--tail N]` | Shows active live/orphaned workers and recent redacted events from `.kstack/events.jsonl`. |
| `kstack repo-map [--max-files 50] [--symbols]` | Reports Git state, stack, scripts and files. The `scan` field flags incomplete traversal, unreadable paths and symbol truncation after eight matches per file. |
| `kstack context [--base <rev>] [--files a,b] [--query "..."] [--max-tokens 800] [--read-only]` | Ranks diff files, blast-radius dependents, impacted tests, and query symbol matches strictly within a token budget. |

### Verification & Quality Gates
| Command | What It Does |
| :--- | :--- |
| `kstack verify [--max-lines 40] [--timeout-ms N] [--no-log] [--no-dedupe] [--quiet] -- <cmd...>` | Runs asynchronously, preserves exit codes, redacts logs, streams progress to `stderr` on TTY, deduplicates repeated failure signatures, and records verification freshness. |
| `kstack gate [--tier 0\|1\|2] [--base <rev>\|--staged] [--read-only] [--with-linter] [--with-tier2] [--lcov <path>]` | Single-diff quality gate combining `blast-radius`, `deslop`, `tamper`, `doc-check --secrets`, optional `diff-cov`, and optional `oxlint` `crap`. |
| `kstack handoff check [<file>\|--stdin] [--mode read-only\|write] [--allowed a,b] [--baseline-dirty a,b]` | Validates structured worker handoff contracts, exit codes, false-green traps, `file:line` bounds, read-only cleanliness, and slice limits. |
| `kstack deslop [--staged\|--base main] [--fix [--dry-run]] [--with-linter] [--with-tier2] [--secret-scan] [--require-tool name@x.y.z]` | Lints added diff lines for debug logs, type/lint evasions, empty catches, unused imports, TODOs, and comment bloat. `--with-linter` runs local `biome`/`oxlint`/`eslint`/`ruff`; `--with-tier2` runs installed `ast-grep`/`knip`/`jscpd`/`osv-scanner`. |
| `kstack tamper [--staged\|--base main] [--warn]` | Detects deleted/skipped tests, weakened assertions (equality to truthy checks, dropped assertion counts), comment-aware inline suppressions, and added mocks. |
| `kstack guard-bash "<cmd>" [--stdin] [--warn]` | Flags git hook-bypass commands (`--no-verify`, `commit -n`, `core.hooksPath`). `--stdin` speaks the Claude Code / Codex `PreToolUse` JSON hook contract. |
| `kstack doc-check [--staged\|--base main] [--secrets] [--no-symbols] [--warn]` | Verifies backticked repo paths, line bounds, code symbols, and deleted-file doc references on added prose. `--secrets` adds zero-dep token, `.env`, and personal home-path scanning. |
| `kstack diff-cov <lcov.info> [--min 80] [--staged\|--base main] [--require-all] [--warn]` | Validates LCOV and gates executable added-line coverage against `--min`. |
| `kstack crap [lcov.info] [--max-cc 10] [--max-crap 30] [--staged\|--base main\|--all] [--warn]` | Computes per-function cyclomatic complexity via `oxlint` and CRAP score (`cc² × (1 − cov)³ + cc`) against LCOV on changed functions. |
| `kstack mutant --file <f> --find <old> --replace <new> [--test a,b] [--cmd "<cmd>"]` | Applies one exact mutation, runs preflight + mutated tests, reports `KILLED`/`SURVIVED`, restores bytes even on `SIGINT`/`SIGTERM`, and recovers dead-PID lock state. |
| `kstack unslop <file\|--text "..."> [--warn]` | Lints prose for AI buzzwords, hedging filler, sycophancy, and em-dash overuse. |
| `kstack blast-radius [--base main] [--files a,b]` | Resolves literal relative JS/TS imports. Reports aliases and other language import hints separately as candidates. Use --max-files to change the 800-file scan limit. Partial scans report unknown risk unless already high. |
| `kstack bench [--runs 5] [--warmup 1] [--save\|--compare] -- <cmd...>` | Runs repeatable benchmarks with min, median, p95, max, stddev, and baseline deltas. |
| `kstack spec-check <spec.md\|rows.tsv> [--spec-kit] [--tests dir] [--results report.tap]` | Reports declared completion, source references and passing evidence separately. |

For `spec-check`, give each requirement a unique ID such as `[REQ-1]` and include it in the corresponding top-level test title. Capture fresh Node TAP output and check the test command exit code before relying on coverage.

```bash
node --test --test-reporter=tap test/*.test.mjs > results.tap &&
  kstack spec-check spec.md --tests test --results results.tap
```

Only passing top-level TAP 13 results tagged with the exact bracketed ID count. All tagged results for that ID must pass. Nested tests, source mentions and checked boxes alone provide no passing evidence. Missing evidence leaves gaps (exit 1). Invalid reports or specs exit 2. Review the assertions and report freshness separately.

For Spec Kit Markdown, run `kstack spec-check tasks.md --spec-kit --tests test --results results.tap`. This opt-in reader accepts bullets such as `- [X] T001 [P] Create endpoint` and `- **FR-001**: Require a name`. It recognizes T, FR- and SC- followed by digits. It skips unrelated bullets and fenced examples. Use `[T001]` or `[FR-001]` in top-level test names.

Preview fixes with `kstack deslop --fix --dry-run`. The preview skips external linters and retains the lint exit code. Run `kstack deslop --fix` to trim trailing spaces or tabs and remove standalone JavaScript or TypeScript debugger lines on added lines only. By default this checks unstaged changes. With `--base main`, the diff includes changes since that base. Fixes write only to the working tree. Audit staged changes separately with `--staged`. Combining it with `--fix` exits 2.

Use `--json` for `fixes` counts (proposed, applied, skipped, conflicts) and per-line `details`. If a line changed since analysis, review the conflict and rerun the command.

### Optional tools

Run `kstack doctor --json` to inspect tool versions and selection. Doctor invokes version probes only. Run it in trusted projects because it executes local binaries. No installation or network service is required. The core works without these tools.

- `kstack deslop --with-linter` runs local `node_modules/.bin/biome` or, if absent, local ESLint on changed JS/TS files. Python uses Ruff from `PATH`. External linters inspect whole files. Native findings and edits remain scoped to additions. Staged working-tree linting exits 2 because file contents can differ from the index.
- `kstack doctor --require-tool ruff@0.17.8` checks a version. `kstack deslop --require-tool ruff@0.17.8` also runs Ruff when Python files have additions. Use one exact pin per invocation. Pins cannot be disabled or combined with a fix preview.
- `kstack deslop --staged --secret-scan` checks staged changes with Gitleaks from `PATH`, including non-code files. It suppresses snippets and raw scanner output. A missing scanner fails the request. The [hook example](hooks/README.md) is optional.
- `checks[]` reports tool, version, scope, selection, status, reason and fallback. An unavailable optional linter leaves native checks active. A skipped check had no applicable input. A doctor pass covers discovery only. Deslop exits 0 for completed clean checks, 1 for findings and 2 for invalid usage, unmet pins or execution errors. `--warn` softens findings only.

### Git, PRs & Autonomy
| Command | What It Does |
| :--- | :--- |
| `kstack worktree <audit\|prune> [--base main] [--apply]` | Classifies git worktrees (`safe-to-prune`, `dirty-keep`, `unmerged-active`) and rechecks clean merged candidates before removal. Keeps current, locked, missing and unverifiable worktrees and those with ignored files. Removal failures exit 1. |
| `kstack pr-status [pr-number]` | Compact ~150-token PR mergeability, failing checks, and review status via `gh`. |
| `kstack queue <show\|add\|update\|ready\|next\|reset>` | Persistent `.kstack/queue.json` state machine for `autopilot-full` and `autopilot-stack`. |

Set prerequisites with `queue add "Wire API" --depends-on Q1,Q2` or replace them with `queue update Q3 --depends-on Q2`. Use `--depends-on none` to clear them. The queue rejects unknown IDs and cycles. Older items default to no dependencies.

`queue ready --json` lists eligible pending items in insertion order. Stack mode accepts verified or merged prerequisites. Full mode waits for merges. `queue next` resumes in-progress work first. Neither command reserves a task. State and queue writers serialize updates using a local process lock and replace JSON atomically. Use a single host per queue.

### Skills, Evals & Setup
| Command | What It Does |
| :--- | :--- |
| `kstack doctor [--require-tool name@x.y.z]` | Inspect optional tools and selected backends. |
| `kstack eval [cases.json\|--suite all]` | Runs deterministic routing & triage trigger evaluations (26 built-in cases covering all 25 playbooks). |
| `kstack audit-skills [--compare <upstream-dir>]` | Validates `SKILL.md` frontmatter and measures token counts vs upstream `pstack`. |
| `kstack skill-ci [--max-tokens 700] [--warn-budget]` | Full CI check: frontmatter, token budgets (errors by default), internal markdown links, and all 150 trigger evals. |
| `kstack setup <status\|install> [--target all] [--apply]` | Inspects and symlinks skills into Antigravity, Claude Code, Codex, and Cursor. |

---

### Evaluation suites

Run `kstack eval --suite all` for the expanded diagnostic suite or select a category with `--suite negation`. The available categories are `baseline`, `variations`, `competing-triggers`, `negation`, `tier-boundaries`, `ambiguity` and `formatting`. Each file in `evals/` also works as a custom suite. Choose one selector per run.

Use `--json` for category scores and failures identified by suite and one-based case number. Overall accuracy weights individual cases. A mismatch exits 1. CI requires the original baseline and Tier 2 recall to stay at 100%, with at least 95% playbook, tier and combined accuracy. Unrecognized requests route to alignment for clarification.

The initial 150 cases include 20 tier boundaries, with five extra risk examples pending confirmed historical regressions. Add a regression category when confirmed examples exist. Review new expectations independently before measuring them.

Run `kstack eval` for the built-in suite or `kstack eval cases.json --json` for a custom suite. A supplied file must contain a nonempty JSON array. For example, save this as `cases.json`.

```json
[
  { "prompt": "Fix typo in README", "expectedPlaybook": "bug-fix", "expectedTier": 0 },
  { "prompt": "Review this PR before merging", "expectedPlaybook": "code-review" }
]
```

Each case requires a nonblank prompt and a registered playbook name. Only `expectedTier` is optional and accepts the integers 0, 1 or 2. Unknown fields fail validation. Kstack validates the whole suite before routing.

The report identifies the suite and file. Playbook accuracy counts every case. Tier accuracy counts only cases with an expected tier and returns a null rate if none are specified. Combined accuracy requires every specified expectation to match. Coverage counts distinct expected playbooks. Partial coverage is allowed.

Exit 0 means every case passed. Exit 1 means at least one expectation failed. Exit 2 indicates an input or configuration error. A missing or invalid file never selects the built-in suite.

## Playbooks, Principles & Skills

<details>
<summary><strong>25 Playbooks</strong> (in <code>skills/kstack-mode/playbooks/</code>)</summary>

`alignment` · `authoring-a-skill` · `autonomous-run` · `autopilot-full` · `autopilot-stack` · `babysit` · `bug-fix` · `code-review` · `eval` · `feature` · `hillclimb` · `investigation` · `multi-phase-plan` · `opening-a-pr` · `pause-safely` · `perf-issue` · `prototype` · `refactoring` · `research` · `runtime-forensics` · `session-pickup` · `shipping` · `trace-forensics` · `visual-parity` · `worktree-cleanup`

</details>

<details>
<summary><strong>24 Phase-Gated Principles</strong> (in <code>skills/kstack-mode/references/principles-by-phase.md</code>)</summary>

- **Intake:** Attack the premise · Experience first · Foundational thinking · Redesign from first principles · Never block on the human
- **Design:** Model the domain · Boundary discipline · Type-system discipline · Laziness protocol · Subtract before you add · Minimize reader load · Exhaust the design space · Separate before serializing shared state · Make operations idempotent · Outcome-oriented execution
- **Build:** Sequence verifiable units · Migrate callers then delete legacy APIs · Build the lever · Guard the context window
- **Verify:** Prove it works · Fix root causes · Test behavior not implementation · Explain the number
- **Ship & Meta:** Encode lessons in structure

</details>

<details>
<summary><strong>45 Skills</strong> (in <code>skills/</code>)</summary>

`anyharness` · `architect` · `arena` · `attack-the-premise` · `automate-me` · `benchmark-checklist` · `blast-radius` · `bro` · `correct` · `create-formal-verification-skill` · `create-verification-skill` · `deslop` · `documentation-impact` · `figure-it-out` · `how` · `in-your-own-words` · `interrogate` · `ketchup` · `ketchup-video` · `kstack-help` · `kstack-mode` · `kstack-tdd` · `kstack-teach` · `maintain-formal-verification-skill` · `maintain-verification-skill` · `no-comments` · `no-prose` · `pr-recap` · `prove-it-works` · `recall` · `reflect` · `reframe` · `runtime-probes` · `setup-kstack` · `sharpen` · `show-me-your-work` · `spec-probes` · `statechart` · `swarm` · `technical-writing` · `typescript-best-practices` · `unslop` · `verify-commands` · `why` · `workshop`

</details>

---

## Deterministic Git Hooks

Want `kstack` to guard your commits automatically even when you aren't in `/kstack-mode`? Copy the bundled pre-commit hook:

```bash
cp hooks/pre-commit-verify.sh .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```

See [hooks/README.md](hooks/README.md) for wiring `kstack` into Claude Code and Cursor lifecycle hooks too.

---

## License & Credits

MIT License. Built with huge appreciation for **Lauren Tan (`@poteto`)**'s original `pstack` philosophy and playbooks. See [LICENSE](LICENSE) and [CREDITS.md](CREDITS.md) for full attribution.
