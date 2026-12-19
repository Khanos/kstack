# Playbook: Eval

Test whether a skill, prompt, or structural change improves agent behavior before promoting it.

1. **Defined.** State the hypothesis and concrete pass/fail rubric (or trigger cases JSON).
2. **Baselined.** Run `kstack eval` (or `kstack bench`) before the change and record baseline scores.
3. **Tested.** Apply the candidate change and re-run the exact same eval suite.
4. **Decided.** Promote only if metrics improve without regressions; otherwise revert and log why in `kstack state note`.

**Reply:** hypothesis, before/after eval scores, regressions checked, and promote/revert decision.
