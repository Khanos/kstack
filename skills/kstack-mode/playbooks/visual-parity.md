# Playbook: Visual Parity

Achieve pixel-accurate UI equivalence when matching a design mock or migrating a styling system.

1. **Captured.** Capture reference and current screenshots at matching viewport, DPR, and theme states.
2. **Diffed.** Enumerate exact visual discrepancies (layout, spacing, typography, color, states: hover/focus/empty/loading/error).
3. **Adjusted.** Apply minimal styling fixes reusing existing design tokens and shared UI components.
4. **Re-verified.** Re-capture and compare until zero unintended visual diffs remain; run `kstack deslop`.

**Reply:** list of visual diffs resolved, reused tokens/components, and before/after evidence.
