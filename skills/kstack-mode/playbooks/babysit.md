# Playbook: Babysit

Drive an open PR or stack to merge-ready through conflicts, review comments, and CI checks.

1. **Inspected.** Run `kstack pr-status [pr]` to get mergeability, failing checks, and review decision in one shot.
2. **Rebased.** If conflicts exist, rebase onto the base branch and re-run `kstack verify` on local tests.
3. **Triaged.** Judge each review comment (human or bot) on its merits. Fix valid issues; reply concisely with evidence when declining.
4. **Repaired.** Fix failing CI checks at the root cause, run `kstack deslop` on the repair, and push.
5. **Confirmed.** Re-run `kstack pr-status` until `readyToMerge=true` or report the exact remaining blocker.

**Reply:** PR URL, checks fixed, review threads resolved, and merge-ready status.
