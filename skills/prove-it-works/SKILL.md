---
name: prove-it-works
description: Gate task completion on real runtime evidence using `kstack verify`, not proxies or "it compiles".
---

# Prove It Works

Never claim a task is done without empirical proof on the real surface.

1. Run the real build, test, or repro command through `kstack verify -- <cmd>`.
2. Run `kstack tamper` to verify tests were not skipped, deleted, or weakened to go green; use `kstack mutant` to prove tests catch a concrete bug, `kstack diff-cov <lcov.info>` when LCOV output is available, and `kstack crap <lcov.info>` when `oxlint` is installed.
3. Treat "it compiles", typechecks, or mocked-only unit tests as **necessary, not sufficient**.
4. For bug fixes, show the repro failing before the fix and passing after.
5. For refactors, show existing behavior tests passing unchanged.
6. Cite the exact command, exit code, and observed output in your reply.
