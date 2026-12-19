# Playbook: Hillclimb

Scientific iteration loop improving one metric against a target with one commit per accepted win.

1. **Baselined.** Lock the exact evaluation command, baseline metric, and target in `kstack state note`.
2. **Hypothesized.** Propose one falsifiable change per iteration.
3. **Measured.** Implement, run `kstack verify -- <eval-cmd>`, and compare against the previous best.
4. **Accepted or reverted.** Keep and commit wins; revert regressions immediately and log why in `kstack state note`. Repeat until target or budget is reached.

**Reply:** table of iterations (change, metric delta, keep/revert), final score, and command to reproduce.
