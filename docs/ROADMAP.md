# Kstack roadmap

Keep the core local, deterministic and free of runtime package dependencies. The CLI should run on Node.js 20 or later without optional integrations. This document tracks implementation order. Update each phase when its checks pass and record remaining limitations.

See the [implementation plan](plans/2026-12-22-deterministic-tools.md) and [local comparison results](tool-comparisons.md) for the adoption decisions.

## Delivery sequence

| Phase | Status | Outcome and acceptance criteria |
| --- | --- | --- |
| 1. Verification | Done | Preserve child exit codes, fail on signals and execution errors, and support optional timeouts. Timeouts target the direct child. |
| 2. CLI parsing | Done | Validate typed flags across all 18 engines and preserve child arguments. Explicit false disables writes. |
| 3. Diff-aware fixes | Done | Preview changes, check added lines before editing, preserve formatting and reject staged fixes. Detection remains line-based. |
| 4A. Evaluation integrity | Done | Validate suites before routing. Identify the source, separate routing and tier scores, report playbook coverage and test exit codes. |
| 4B. Routing quality | Done | The 150 frozen cases went from 76 to 150 combined matches. CI checks the baseline, Tier 2 recall and aggregate accuracy. This measures the known fixtures. |
| 5. Worktree safety | Done | Protect unverified, locked, current and dirty worktrees. Recheck candidates and report failed removals. |
| 6. Shared adapters | Done | Version probes, exact pins, bounded execution and structured findings for Ruff, Biome and ESLint. Staged working tree linting is rejected. |
| 7. Doctor | Done | Text and JSON report discovery, versions, selection and fallback. No installs. |
| 8. Secret detection and structural linting | Pilot | Explicit staged Gitleaks check with redacted output. Oxlint, ast-grep and Knip evaluated on a small fixture. Wider trials remain open. |
| 9. Blast radius | Done | Native resolver retained. Ripgrep enumeration was slower on both projects and diverged on unreadable directories. |
| 10. Output compression | Pilot | Native TypeScript and pytest failure filters tested on captured logs. Other runners keep generic filtering. |
| 11. Repository mapping | Done | File, depth and symbol limits are visible. Tree-sitter remains experimental. |
| 12. Specification coverage | Done | Optional Spec Kit bullet subset, explicit evidence distinctions and tagged TAP results. |
| 13. Prose analysis | Done | Native Markdown masking covers fences, indents and single-line code spans. Vale remains optional research. |
| 14. State persistence | Done | Local writer locks and atomic replacement for state and queue. Tested concurrent updates and recovery after process exit. |
| 15. Task dependencies | Done | Prerequisite validation, mode-specific readiness and in-progress resumption. Scheduling remains advisory. |
| 16. Benchmarking and evaluation | Comparison done | Native and Hyperfine timings recorded. Routing evaluation stays offline. Any future model evaluation requires opt-in, provider choice and a cost cap. |

## Adapter policy

- Keep native behavior available. Automatic selection must report the backend, version and any fallback. Explicit requests for missing tools must fail clearly.
- Let CI pin required tools and versions. Report unavailable checks separately from successful checks.
- Normalize diagnostics and preserve tool failures. External fixes must follow the same diff and conflict checks as native fixes.
- Compare precision, latency, token savings, reproducibility, offline support, licensing and maintenance cost before adopting a tool. Named tools are candidates.

## Release checks

Run `node ./bin/kstack.mjs verify -- npm run ci` and `node ./bin/kstack.mjs deslop --staged --allow-console` before committing. For documentation changes, run `node ./bin/kstack.mjs unslop README.md` and check changed prose. Track GitHub Actions CI and larger project trials as follow-up work.
