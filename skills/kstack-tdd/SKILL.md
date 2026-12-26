---
name: kstack-tdd
description: Failing-test-first cadence for verifiable units. Test observable behavior, not internal implementation.
---

# kstack TDD

Use when the task has a fast local test path.

1. **Red:** Write one focused test asserting observable behavior (not internal mocks). Run `kstack verify -- <test-cmd>` and confirm it fails for the expected reason.
2. **Green:** Write the smallest implementation that makes the test pass. Run `kstack verify -- <test-cmd>`.
3. **Clean:** Remove duplication or slop, verify with `kstack deslop`, `kstack tamper`, and `kstack verify` (optionally `kstack mutant` to prove tests kill a mutation), then move to the next unit.
