# Playbook: Opening a PR

Prepare and open a clean, reviewable pull request with verified evidence (only when endpoint authorizes pushing/PR).

1. **Impact-checked.** Run `kstack blast-radius --base main` to confirm all affected callers and tests are covered.
2. **Deslopped.** Run `kstack deslop --base main`, `kstack tamper --base main`, and `kstack doc-check --base main --secrets` (or `--staged`) and resolve findings.
3. **Verified.** Run relevant `kstack verify -- <test-cmd>` on the final commit.
4. **Drafted.** Write a concise PR body opening with `## Why`, changes, departures, and verification output; lint with `kstack unslop`.
5. **Opened.** Push branch and open the PR via `gh pr create` (mark `skipped --evidence "<reason>"` if no remote or endpoint stops at local commits).

**Reply:** PR URL (or local branch), blast-radius summary, and verification evidence.
