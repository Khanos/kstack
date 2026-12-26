# Playbook: Shipping

Verify green state, clean diff/prose, and land cleanly up to the authorized endpoint (merge requires explicit authorization).

1. **Verified.** Run full relevant check suite through `kstack verify` and confirm exit 0.
2. **Deslopped.** Run `kstack deslop --base main`, `kstack tamper --base main`, and `kstack doc-check --base main --secrets` (or target branch) and resolve findings.
3. **Unslopped.** Draft PR title/body leading with `## Why` and evidence, then lint with `kstack unslop`.
4. **Published.** Push branch / open PR / merge strictly up to the authorized endpoint (mark `skipped --evidence "<reason>"` for unauthorized steps).

**Reply:** PR/branch link, verification command + result, and any follow-up risks.
