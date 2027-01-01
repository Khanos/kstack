#!/usr/bin/env bash
set -euo pipefail

# Deterministic pre-commit gate using kstack.
# Runs blast-radius, deslop, tamper, and doc-check + native secret scan in one pass.
kstack gate --staged --tier 2

# Optionally run your project's fast test command if KSTACK_VERIFY_CMD is set
if [[ -n "${KSTACK_VERIFY_CMD:-}" ]]; then
  # shellcheck disable=SC2086
  kstack verify -- $KSTACK_VERIFY_CMD
fi
