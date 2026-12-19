---
name: verify-commands
description: Ensure any command cited as proof of completion actually tests the real behavior and runs through `kstack verify`.
---

# Verify Commands

A command is proof only if it would fail when the change is broken.

1. Run every proof command through `kstack verify -- <cmd>` so exit codes are enforced and noise is stripped.
2. Check for false-green traps: `|| true`, swallowed exit codes, mocked-out target code, or filters that match 0 tests.
3. Record the exact command, exit code, and observed output in `kstack state step`.
