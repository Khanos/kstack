# Playbook: Opening a PR

Prepare and open a clean, reviewable pull request with verified evidence.

1. **Impact-checked.** Run `kstack blast-radius --base main` to confirm all affected callers and tests are covered.
2. **Deslopped.** Run `kstack deslop --base main` and resolve mechanical slop.
3. **Verified.** Run `kstack verify -- <test-cmd>` on the final commit.
4. **Drafted.** Write a concise PR body opening with `## Why`, key changes, departures from existing patterns, and verification output; lint it with `kstack unslop`.
5. **Opened.** Push branch and open the PR via `gh pr create` (or report the branch if no remote exists).

**Reply:** PR URL, blast-radius summary, and verification evidence.
