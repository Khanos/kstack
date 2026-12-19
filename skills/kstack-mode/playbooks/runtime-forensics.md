# Playbook: Runtime Forensics

Diagnose a live runtime symptom (memory leak, CPU spin, deadlock, glitch) from instrumentation. Deliverable is a proven diagnosis, not a speculative fix.

1. **Reproduced.** Trigger the symptom under controlled conditions and observe baseline metrics.
2. **Instrumented.** Add targeted timing, allocation, or state-transition probes (avoid shotgun logging).
3. **Isolated.** Bisect hypotheses using live measurements until one mechanism explains the symptom (*Fix root causes*).
4. **Cleaned.** Remove temporary instrumentation (`kstack deslop`) before closing.

**Reply:** observed symptom, confirmed mechanism with runtime evidence, and recommended minimal fix.
