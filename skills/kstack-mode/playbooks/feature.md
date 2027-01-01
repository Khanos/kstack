# Playbook: Feature

Build new behavior from a named data shape in small verifiable units.

1. **Preserved.** Run `kstack repo-map`. Identify existing patterns, helpers, and baseline tests to reuse so untouched callers keep working.
2. **Shaped.** Name the core data shape, types, and invariants before writing logic.
3. **Designed.** For Tier 2 or cross-file changes with multiple plausible shapes, run `architect`. Mark `skipped --evidence "<reason>"` for single-shape Tier 1 tasks.
4. **Built.** Implement in small verifiable units. Delegate disjoint file slices per `delegation.md`.
5. **Proven.** Run targeted behavior tests on the real surface via `kstack verify` (avoid unnecessary E2E unless UI/integration changed). On shared code, run `kstack blast-radius`.
6. **Cleaned.** Run `kstack gate --tier 1` (or `--tier 2` on high-risk changes) once before review/commit, run `kstack unslop` on docs/PR text, and confirm `kstack state freshness` is `fresh`.
7. **Landed.** Commit in clean, green units (mark `skipped --evidence "<reason>"` if endpoint stops before commits).

**Reply:** what changed, data shape chosen, verification evidence, and any departures from existing patterns.
