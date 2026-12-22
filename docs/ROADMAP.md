# Kstack roadmap

Keep the core local, deterministic and free of runtime package dependencies. The CLI should run on Node.js 20 or later without optional integrations. This document tracks implementation order. Update each phase when its checks pass and record remaining limitations.

## Delivery sequence

| Phase | Status | Outcome and acceptance criteria |
| --- | --- | --- |
| 1. Verification | Done | Preserve child exit codes, fail on signals and execution errors, and support optional timeouts. Timeouts target the direct child. |
| 2. CLI parsing | Done | Validate typed flags across all 17 engines and preserve child arguments. Explicit false disables writes. |
| 3. Diff-aware fixes | Done | Preview changes, check added lines before editing, preserve formatting and reject staged fixes. Detection remains line-based. |
| 4A. Evaluation integrity | Done | Validate suites before routing. Identify the source, separate routing and tier scores, report playbook coverage and test exit codes. |
| 4B. Routing quality | Done | The 150 frozen cases went from 76 to 150 combined matches. CI checks the baseline, Tier 2 recall and aggregate accuracy. This measures the known fixtures. |
| 5. Worktree safety | Done | Protect unverified, locked, current and dirty worktrees. Recheck candidates and report failed removals. |
| 6. Shared adapters | Planned | Centralize discovery, version checks, timeouts, output parsing and error handling. Test each adapter in isolation. |
| 7. Doctor | Planned | Report available tools, versions, selected backends and missing requirements without changing the environment. |
| 8. Secret detection and structural linting | Planned | Evaluate Gitleaks, ast-grep, Oxlint and Knip. Redact findings and enforce the editing limits from phase 3. |
| 9. Blast radius | Core done | Resolve relative JS/TS imports, report candidates and incomplete scans. The optional ripgrep benchmark remains deferred. |
| 10. Output compression | Planned | Measure command-specific filters against raw logs. Preserve failures, exit codes and access to original evidence. |
| 11. Repository mapping | Planned | Report truncation and compare native symbol extraction with optional Tree-sitter results on shared fixtures. |
| 12. Specification coverage | Core done | Report declared completion, source mentions and passing tagged TAP tests separately. Spec Kit support remains deferred. |
| 13. Prose analysis | Planned | Protect Markdown code and test optional Vale rules against representative documents. |
| 14. State persistence | Planned | Use atomic updates and test recovery after interrupted writes. |
| 15. Task dependencies | Planned | Track prerequisites, reject cycles and list tasks ready to run. |
| 16. Benchmarking and evaluation | Planned | Compare native benchmarks with Hyperfine. Keep model-based evaluation separate and opt-in, with explicit provider and cost controls. |

## Adapter policy

- Keep native behavior available. Automatic selection must report the backend, version and any fallback. Explicit requests for missing tools must fail clearly.
- Let CI pin required tools and versions. Report unavailable checks separately from successful checks.
- Normalize diagnostics and preserve tool failures. External fixes must follow the same diff and conflict checks as native fixes.
- Compare precision, latency, token savings, reproducibility, offline support, licensing and maintenance cost before adopting a tool. Named tools are candidates.

## Release checks

Run `node ./bin/kstack.mjs verify -- npm run ci` and `node ./bin/kstack.mjs deslop --staged --allow-console` before committing. For documentation changes, run `node ./bin/kstack.mjs unslop README.md` and check changed prose. Track GitHub Actions CI and a trial on another project as follow-up work.
