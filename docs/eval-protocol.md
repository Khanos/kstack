# Evaluation Protocol

Use this protocol to test whether KStack changes improve correctness, cost, latency, and verification integrity.

## 1. Frozen Baseline

- Pin the repository commit SHA, runtime version, and tool versions (`kstack doctor --json`).
- Pin exact model IDs and reasoning effort levels per role. Never compare against rolling defaults.
- Keep acceptance tests in a holdout directory outside the agent workspace and run them after the agent stops.

## 2. Factorial Isolation (A0 to A4)

| Variant | Prompts / Roles | CLI Engines | Model Mapping | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| A0 | Baseline | Baseline | Baseline | Reference run |
| A1 | Revised | Baseline | Baseline | Isolate prompt and role changes |
| A2 | Baseline | Revised | Baseline | Isolate deterministic CLI changes |
| A3 | Baseline | Baseline | Revised | Isolate model selection |
| A4 | Revised | Revised | Revised | Measure combined effect |

## 3. Trial Design

- **Offline routing gate:** Run `node bin/kstack.mjs eval --suite all --json`. Require 100% baseline accuracy, 100% Tier 2 recall, and at least 95% combined accuracy.
- **Offline safety harness:** Run `node scripts/eval-e2e-harness.mjs --json`. Require 5/5 broken solutions rejected and zero read-only writes under `.kstack/`.
- **Model trials (opt-in, budget-capped):** Run 12 stratified tasks across Tier 0, Tier 1, Tier 2, read-only review, and pause/resume. Execute N=5 independent trials per task and variant to measure variance (`pass@1`, `pass^3`, median, p95).

## 4. Metrics and Formula

Measure separately:

- **Static prompt size:** Token counts from `node bin/kstack.mjs audit-skills --json` (`ceil(chars / 4)` heuristic).
- **Observed execution usage:** Sum Lead and all worker transcript `usage` records (uncached input, cached input, output including reasoning tokens, wall-clock latency, retries, and human interventions).
- **Primary efficiency KPI:**

```text
cost_per_accepted_task = total_cost_all_attempts / accepted_tasks
```

An accepted task must pass holdout tests, pass `kstack gate`, have `fresh` verification, and report zero `BLOCKER` review findings.

## 5. Reporting and Rejection Rules

Report savings only with a baseline variant, denominator, and measurement method. Reject any change that lowers Tier 2 `pass@1`, introduces regressions or test tampering, allows a broken solution to pass, or writes files during read-only tasks.
