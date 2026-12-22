---
name: spec-probes
description: Stress-test specs and requirements for edge cases, gaps, and ambiguity, then track coverage with `kstack spec-check`.
---

# Spec Probes

Find hidden gaps in a spec before writing code.

1. For each requirement, probe: empty/null inputs, boundary values, concurrency/retries, error/timeout states, permissions, and backward compatibility.
2. Record concrete requirement IDs (`REQ-1`, `REQ-2`, ...) or TSV rows in the spec/task file.
3. Tag top-level test titles with exact IDs such as `[REQ-1]`. Capture fresh Node TAP 13 results and verify the test command succeeded.
4. Run `kstack spec-check <spec> --tests <test-dir> --results <report.tap>`. Review the assertions and resolve every `[GAP]`. Source references alone cannot prove coverage.
