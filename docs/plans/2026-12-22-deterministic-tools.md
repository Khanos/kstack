# Kstack deterministic tools roadmap

- **Date** 2026-12-22
- **Participants** Codex (host) and Antigravity (`agy`)
- **Rounds** 1, early agreement on architecture and sequencing

## 1. Context and objective

Use the candidates in *Deterministic AI Tools Research* (`deterministic-ai-tools-research.md`) to refine the [existing roadmap](../ROADMAP.md). At `bf9a848`, phases 1–5 are complete, as are the native parts of 9 and 12. Keep Node.js 20+ and zero runtime package dependencies. Users should be able to tell what ran, what failed and which evidence supports a result.

An in-memory probe of [deslop](../../lib/deslop.mjs) with two synthetic Python files reproduced two defects. A simulated Ruff exit 2 with only stderr yielded `clean: true`. A diagnostic at `b.py:27` appeared as `a.py:1`. The current staged path also selects filenames from the index but passes working tree paths to linters. These are the first regression cases.

## 2. Agreed decision

**Start with phases 6 and 7.** Deliver one working path through shared tool discovery, `deslop --with-linter` and a read-only `doctor`. Keep ordinary commands native. Only probe tools for a requested capability or an explicit doctor run. Build the first adapter around Ruff, then apply the same rules to Biome and ESLint before adding more tools.

| Request | Proposed behavior |
| --- | --- |
| Native or `--with-linter=false` | No external linter probes. Preserve native findings and exit behavior. |
| `--with-linter` | Preserve local Biome then local ESLint preference for JS/TS and PATH Ruff for Python. Report absent optional tools and native fallback. Qualify any clean result by scope. |
| `--require-tool ruff@<exact-version>` | Proposed CI option for `deslop` and `doctor`. Require the named tool and version. On applicable files use that backend. Reject unknown names, invalid pins and contradictory flags. |
| Selected tool fails | Distinguish tool failure from lint findings. No silent retry with a different backend. |

Preserve existing JSON keys and add `checks[]` with tool, resolved version, scope, status, fallback and reason. Distinguish passed, findings, unavailable, skipped and error. Mark missing inputs as skipped. For `deslop`, return 0 for successful checks, 1 for findings and 2 for usage, unmet requirements or execution errors. Errors take precedence. Limit `--warn` to findings. Keep text and JSON consistent.

## 3. Debate and trade-offs

- **First PR size.** Antigravity proposed migrating all three linters with a minimal doctor. Codex proposed proving the contract on Ruff first. Ship Ruff and a doctor entry together, then migrate JS/TS in the next PR. Clearly identify any integrations still outside doctor coverage.
- **Staged input.** Reject `--staged --with-linter` and staged requests for working tree linters with exit 2 until an adapter can read the exact index contents. This narrows an existing flag combination. Document the change and preserve native `--staged`. Keep `--staged --fix` invalid and previews free of external calls. Reject a required check in preview mode.
- **Adoption cost.** Both reviewers favored measuring tools locally. Treat the research's time, speed and accuracy estimates as hypotheses. Defer automatic RTK wrapping, external edits and a general plugin system. Keep Difftastic a potential review aid. A whitespace-ignoring diff can hide meaningful changes and must never drive fixes.

## 4. Implementation sequence

1. **PR 1, Ruff and minimal doctor (6–7).** Add regression cases to `test/deslop.test.mjs` first. Create `lib/adapters.mjs` for explicit executable resolution, bounded version and execution probes, argument arrays without a shell, and failure classification. Add `lib/adapters/ruff.mjs` for structured diagnostics. Map actual file, line and rule. Treat malformed output, overflow, signals, timeouts and unexplained nonzero exits as errors. Wire `lib/deslop.mjs`, `lib/doctor.mjs`, `lib/cli-utils.mjs` and `bin/kstack.mjs`. Doctor reports discovery and selection in text and JSON without linting, installing or writing project state. Document flags and staged behavior in `README.md`.
2. **PR 2, complete phases 6–7.** Add Biome and ESLint adapters under `lib/adapters/`. Replace the remaining direct linter launches in `lib/deslop.mjs`. Test precedence, supported versions and multi-file output. Report whole-file lint scope separately from added-line checks. Keep native fixes restricted to added lines with conflict checks. Update `docs/ROADMAP.md` only after each phase passes.
3. **Secret detection and structural checks (8).** Pilot Gitleaks via an explicit staged-only check in `lib/deslop.mjs` and an opt-in example in `hooks/README.md`. Scan the staged patch independently of the code-extension filter, including configuration files. Emit only approved metadata such as rule, path and line. Suppress raw diagnostics and matching snippets across all output paths, including native findings on the same line. Block rollout if a synthetic marker reaches output or logs. Compare Oxlint against existing coverage next. Revisit ast-grep for specific false positives and Knip separately for project-wide analysis.
4. **Independent experiments (9–10).** Benchmark ripgrep in `lib/blast-radius.mjs` against the sorted native walk. Keep the existing resolver. Compare hidden and ignored files, the 800-file boundary, unreadable paths, candidates, dependents, tests and partial risk. In `lib/verify.mjs`, replay captured logs through native filters, starting with TypeScript and pytest. Compare against today's generic filter. Keep command execution, classification and captured logs unchanged. Extend to other runners only with representative fixtures.
5. **Context and evidence (11–13).** Expose truncation in `lib/repo-map.mjs` before comparing Tree-sitter. Keep Spec Kit import in `lib/spec-check.mjs` contingent on examples that separate declared completion, references and passing tagged TAP evidence. Protect Markdown code in `lib/unslop.mjs` before evaluating Vale.
6. **Persistence before dependencies (14–15).** In `lib/state.mjs` and `lib/queue.mjs`, use same-directory temporary writes and atomic replacement. Serialize read-modify-write operations to prevent lost updates. Read legacy v1 items as having no prerequisites. Add `--depends-on Q1,Q2` and `queue ready`. Reject unknown, self and cyclic edges. List eligible pending items in queue order. Let `next` retain in-progress work and skip blocked pending items. Following the autopilot playbooks, accept verified or merged prerequisites in stack mode and require merged in full mode. Readiness alone grants no exclusive claim.
7. **Benchmarking and evaluation (16).** Compare Hyperfine and `lib/bench.mjs` on identical commands and warmups. Keep `lib/eval.mjs` deterministic by default. Any model evaluation needs separate opt-in, provider selection and a spending limit.

## 5. Verification strategy

- **First merge gate.** Add `test/adapters.test.mjs` and `test/doctor.test.mjs`. Use isolated fake executables for success, missing binaries, pin mismatch, invalid output, stderr-only failure, signal, overflow and timeout. Assert real locations, exit codes, fallback visibility and unchanged files. Include partially staged files, preview and explicit false flags. Run `node --test test/adapters.test.mjs test/deslop.test.mjs test/doctor.test.mjs test/flags.test.mjs` without installed linters.
- **Later gates.** Test staged-only and unstaged-only synthetic markers, interrupted writes, simultaneous queue updates, legacy queues and both readiness modes. In `test/verify.test.mjs`, preserve failure identifiers, exit codes, signals, timeout and captured evidence. In `test/blast-radius.test.mjs`, require identical results and completeness on shared fixtures.
- **Adoption gate.** Record versions, fixture sizes, repeated median and p95 latency, estimated tokens, missed findings and false positives on kstack and a second representative project. Require a repeatable gain over the native baseline without losing required evidence. Record offline behavior, licensing and maintenance cost. Keep inconclusive candidates deferred.
- **Release.** Run `node ./bin/kstack.mjs verify -- npm run ci`, `node ./bin/kstack.mjs deslop --staged --allow-console` and `node ./bin/kstack.mjs unslop README.md`. Check changed prose separately.

## 6. Open decision

The proposed first PR rejects staged working tree linting. If existing users need that combination immediately, move index-backed linting into PR 1 and budget for partially staged files and project configuration resolution. The default pre-commit hook uses native staged checks and can stay unchanged.
