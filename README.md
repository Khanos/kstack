# kstack

Deterministic-first, token-optimized engineering workflows for AI coding agents — evolved from [poteto's `pstack`](https://github.com/cursor/plugins/tree/main/plugins/pstack) and [`mdsmithaustin/pstack`](https://github.com/mdsmithaustin/pstack).

Works across **Antigravity, Claude Code, Codex, and Cursor** via the standard `SKILL.md` format + a zero-dependency Node.js CLI (`kstack`).

## Why `kstack`?

`pstack` proved that AI coding agents write far better software when guided by playbooks, engineering principles, and strict verification. `kstack` keeps that rigor while fixing the main token and reliability bottlenecks:

1. **Deterministic scripts replace LLM willpower:** Routing, state tracking, diff slop linting, prose linting, test output filtering, and repo mapping run as fast local Node.js commands instead of burning tokens asking the LLM to do mechanical checks.
2. **Complexity Triage Gate (`Tier 0 / 1 / 2`):** Trivial 1-file fixes skip playbook ceremony completely; complex/high-risk tasks get full `kstack-mode` rigor.
3. **Phase-gated principles & terse runtime skills:** Principles load only for the active phase (Intake, Design, Build, Verify, Ship) instead of paying for all rules on every turn.
4. **Strict subagent contracts & model tiering:** Subagents return bounded summaries (`<=200` tokens) and route mechanical work to faster models.

## Requirements

- Node.js `>= 20` (zero external npm dependencies)
- `git`

## Quick Start

```bash
# Link the CLI globally from your local clone
npm link

# Or run directly without linking
node ./bin/kstack.mjs help
```

### Installing the Skills (Multi-Harness)

Point your agent harness to the `skills/` directory (or copy/symlink into your harness skills folder, or install with `npx skills` once published to GitHub):

- **Antigravity:** `~/.gemini/config/skills/` or workspace `.agents/skills/`
- **Claude Code:** `~/.claude/skills/` or `.claude/skills/`
- **Codex / Cursor:** `~/.agents/skills/` or project skills directory

Then invoke `/kstack-mode <your goal>` in any supported agent.

## CLI Reference

| Command | Purpose |
| :--- | :--- |
| `kstack triage "<goal>" [--files N] [--tier 0\|1\|2]` | Classify task into Tier 0 (fast path), Tier 1 (standard), or Tier 2 (full rigor). |
| `kstack route "<goal>" [--playbook name] [--init]` | Deterministically match 1 playbook, extract steps, and optionally initialize `.kstack/state.json`. |
| `kstack state <show\|init\|step\|note\|reset>` | Persist and resume playbook progress in `.kstack/state.json` (~100 tokens on resume). |
| `kstack verify [--max-lines 40] -- <cmd...>` | Run build/test/repro command, gate on exit code, strip passing noise, and save raw output to `.kstack/last-verify.log`. |
| `kstack deslop [--staged] [--base HEAD] [--warn]` | Lint added diff lines for debug logs, commented-out code, TODOs, narrating comments, conflict markers, and oversized diffs. |
| `kstack unslop <file\|--text "..."> [--warn]` | Lint prose/PR descriptions for AI buzzwords, hedging filler, sycophancy, and em-dash overuse. |
| `kstack repo-map [--max-files 50] [--symbols]` | Generate a compact structural snapshot (git state, stack, scripts, files, optional symbols) in ~500 tokens. |
| `kstack audit-skills [--compare <upstream-dir>]` | Validate `SKILL.md` frontmatter and measure total token footprint vs upstream `pstack`. |

All commands support `--json` for structured machine output.

## Repository Layout

```text
kstack/
├── bin/kstack.mjs                  # Zero-dep ESM CLI entrypoint
├── lib/                            # Deterministic engines (triage, route, state, verify, deslop, unslop, repo-map, audit-skills)
├── skills/
│   ├── kstack-mode/
│   │   ├── SKILL.md                # Terse front-door skill
│   │   ├── playbooks/              # 12 compressed playbooks (bug-fix, feature, refactoring, etc.)
│   │   └── references/             # Phase-gated principles, delegation contract, triage rules
│   ├── architect/SKILL.md
│   ├── attack-the-premise/SKILL.md
│   ├── deslop/SKILL.md
│   ├── interrogate/SKILL.md
│   ├── kstack-tdd/SKILL.md
│   ├── prove-it-works/SKILL.md
│   ├── reframe/SKILL.md
│   └── unslop/SKILL.md
├── hooks/                          # Example deterministic git/agent hooks
└── test/                           # Node built-in test suite (`npm test`)
```

## Testing & Token Audit

```bash
npm test
npm run audit:tokens
```

## License & Attribution

MIT License. See [LICENSE](LICENSE) and [CREDITS.md](CREDITS.md) for upstream attribution to Lauren Tan (`@poteto`).
