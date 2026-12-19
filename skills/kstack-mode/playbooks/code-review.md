# Playbook: Code Review

Review changes for correctness, root causes, reader load, and missing verification.

1. **Scanned.** Run `kstack deslop --base <target>` to catch mechanical slop deterministically first.
2. **Checked.** Inspect the diff against surrounding callers, data shapes, edge cases, and behavior tests.
3. **Ranked.** Group findings by severity (bug/security > design/maintainability > nit). Skip style nitpicks a linter owns.

**Reply:** verdict, ranked findings with file:line references and concrete fixes, plus any missing verification.
