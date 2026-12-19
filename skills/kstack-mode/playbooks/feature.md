# Playbook: Feature

Build new behavior from a named data shape in small verifiable units.

1. **Preserved.** Run `kstack repo-map`. Identify existing patterns, helpers, and tests to reuse so untouched callers keep working.
2. **Shaped.** Name the core data shape, types, and invariants before writing logic.
3. **Designed.** For Tier 2 or cross-file changes with multiple plausible shapes, run `architect` and settle tradeoffs. Skip for single-shape Tier 1 tasks.
4. **Built.** Implement in small verifiable units. Delegate disjoint file slices to subagents (<=200-token summary contract).
5. **Proven.** Verify on the real surface with `kstack verify` and behavior-focused tests.
6. **Cleaned.** Run `kstack deslop` on the diff and `kstack unslop` on docs/PR text.
7. **Landed.** Commit in clean, green units.

**Reply:** what changed, data shape chosen, verification evidence, and any deliberate departures from existing patterns.
