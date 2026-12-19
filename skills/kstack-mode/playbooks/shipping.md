# Playbook: Shipping

Verify green state, clean diff/prose, and land cleanly.

1. **Verified.** Run full check suite through `kstack verify` and confirm clean exit 0.
2. **Deslopped.** Run `kstack deslop --base main` (or target branch) and resolve findings.
3. **Unslopped.** Draft PR title/body leading with `## Why` and evidence, then lint it with `kstack unslop`.
4. **Published.** Push branch / open PR / merge according to the user's endpoint.

**Reply:** PR/branch link, verification command + result, and any follow-up risks.
