#!/usr/bin/env bash
set -euo pipefail

# Deterministic pre-commit gate using kstack.
# 1. Fail on mechanical slop in staged diff
kstack deslop --staged

# 2. Fail on test tampering (deleted/skipped tests, weakened assertions, suppressions)
kstack tamper --staged

# 3. Fail on broken doc links, deleted-file doc refs, or native secrets in staged diff
kstack doc-check --staged --secrets

# 4. Optionally run your project's fast test command if KSTACK_VERIFY_CMD is set
if [[ -n "${KSTACK_VERIFY_CMD:-}" ]]; then
  # shellcheck disable=SC2086
  kstack verify -- $KSTACK_VERIFY_CMD
fi
