# Principles by Phase

Load active phase only.

## Intake
- **Attack the premise.** 2+ failed fixes on one assumption → test premise directly.
- **Experience first.** User clarity beats implementation convenience.
- **Foundational thinking.** Name core types, invariants, shared state before scaffolding.
- **Redesign from first principles.** Fit new requirements cleanly; keep design if it fits.
- **Never block on the human.** Proceed on reversible work; ask on irreversible/product forks.

## Design
- **Model the domain.** Types, tables, or state machines beat scattered conditionals.
- **Boundary discipline.** Parse untrusted inputs at boundaries; trust internal types.
- **Type-system discipline.** Make illegal states unrepresentable.
- **Laziness protocol.** Smallest complete change; deletion beats abstraction.
- **Subtract before you add.** Delete dead code before building.
- **Minimize reader load.** Collapse one-caller wrappers; shrink mutable scope.
- **Exhaust the design space.** Compare 2-3 cheap sketches for novel UX/architecture.
- **Separate before serializing shared state.** Remove contention before adding locks.
- **Make operations idempotent.** Retries converge to the same state.
- **Outcome-oriented execution.** Converge on target architecture; skip shims.

## Build
- **Sequence verifiable units.** Small units, each ending in a green check.
- **Migrate callers then delete legacy APIs.** One wave; no zombie paths.
- **Build the lever.** Script repetitive work/checks; reuse existing tools first.
- **Guard the context window.** Offload bulk reads/logs to scripts or subagents.

## Verify
- **Prove it works.** Real surface evidence, not mocks or "it compiles".
- **Fix root causes.** Fix first point of failure; guards only handle valid states.
- **Test behavior, not implementation.** Assert observable outcomes.
- **Explain the number.** Confirm what limits a metric before trusting it.

## Ship & Meta
- **Encode lessons in structure.** Repeated rule → lint, test, hook, or script.
