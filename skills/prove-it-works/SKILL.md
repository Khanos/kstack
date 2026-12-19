---
name: prove-it-works
description: Gate task completion on real runtime evidence using `kstack verify`, not proxies or "it compiles".
---

# Prove It Works

Never claim a task is done without empirical proof on the real surface.

1. Run the real build, test, or repro command through `kstack verify -- <cmd>`.
2. Treat "it compiles", typechecks, or mocked-only unit tests as **necessary, not sufficient**.
3. For bug fixes, show the repro failing before the fix and passing after.
4. For refactors, show existing behavior tests passing unchanged.
5. Cite the exact command, exit code, and observed output in your reply.
