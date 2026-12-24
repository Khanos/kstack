---
name: verify-commands
description: Ensure any command cited as proof of completion actually tests the real behavior and runs through `kstack verify`.
---

# Verify Commands

A command is proof only if it would fail when the change is broken.

1. For write tasks, run proof commands through `kstack verify -- <cmd>` to enforce exit codes and strip noise. For strict read-only tasks, run the command directly without writing `.kstack/` logs or state.
2. Check for false-green traps: `|| true`, swallowed exit codes, mocked-out target code, or filters that match 0 tests.
3. Record exact command, exit code, and observed output in your reply (and `kstack state step` when a write session is active).
