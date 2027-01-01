---
name: prove-it-works
description: Gate task completion on real runtime evidence using `kstack verify`, not proxies or "it compiles".
---

# Prove It Works

Never claim a task is done without empirical proof on the real surface.

1. On write tasks, run the real build, test, or repro command through `kstack verify -- <cmd>`. On read-only tasks, pass `--no-log` (or run directly) to avoid `.kstack/` writes.
2. Run `kstack gate --tier 1` (or `--tier 2` for high-risk changes) and verify `kstack state freshness` is `fresh` after the final edit; use `kstack mutant` to prove tests catch a concrete bug and `kstack diff-cov <lcov.info>` when LCOV output is available.
3. Treat "it compiles", typechecks, or mocked-only unit tests as **necessary, not sufficient**.
4. For bug fixes, show the repro failing before the fix and passing after.
5. For refactors, show existing behavior tests passing unchanged.
6. Cite the exact command, exit code, and observed output in your reply.
