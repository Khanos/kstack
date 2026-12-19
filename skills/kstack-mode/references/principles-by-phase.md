# Principles by Phase

Load only the section matching your current phase.

## Intake
- **Attack the premise.** After >=2 failed attempts sharing an assumption, write the premise down and test it directly.
- **Experience first.** Choose user clarity and reliability over implementation convenience.
- **Foundational thinking.** Identify core types, invariants, and shared state before scaffolding.
- **Redesign from first principles.** Integrate new requirements as if foundational from day one.
- **Never block on the human.** Proceed on reversible work; ask only for irreversible or genuinely ambiguous product forks.

## Design
- **Model the domain.** Encode invariants in types, tables, or state machines instead of scattered conditionals.
- **Boundary discipline.** Validate/parse untrusted data at system boundaries; trust internal types.
- **Type-system discipline.** Make illegal states unrepresentable; avoid stringly-typed APIs.
- **Laziness protocol.** Smallest change that fully solves the task. Bias toward deletion over new layers.
- **Subtract before you add.** Remove dead code/complexity before building on top.
- **Minimize reader load.** Collapse one-caller wrappers; keep mutable scope tight.
- **Exhaust the design space.** For unprecedented UX/architecture, compare 2-3 cheap prototypes before committing.
- **Separate before serializing shared state.** Eliminate concurrent write contention before adding locks.
- **Make operations idempotent.** Design commands/retries to converge to the same end state.
- **Outcome-oriented execution.** Converge on target architecture; avoid throwaway compatibility shims.

## Build
- **Sequence verifiable units.** Split work into small units that each end in a green check.
- **Migrate callers then delete legacy APIs.** Complete migrations in one wave; leave no zombie paths.
- **Build the lever.** Automate repetitive edits or checks with a script reviewers can rerun.
- **Guard the context window.** Offload bulk reading/execution to scripts or subagents; keep summaries in the main thread.

## Verify
- **Prove it works.** Verify against the real artifact/surface via `kstack verify`, not proxies or "it compiles".
- **Fix root causes.** Trace symptoms to the first point of failure; guards only fix legitimate states.
- **Test behavior, not implementation.** Assert observable outcomes so refactors don't break tests.
- **Explain the number.** Before trusting a benchmark/metric, confirm what actually limits it.

## Ship & Meta
- **Encode lessons in structure.** Repeating an instruction twice? Turn it into a lint, test, hook, or `kstack` script.
