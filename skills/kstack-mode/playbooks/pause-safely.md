# Playbook: Pause Safely

Suspend in-flight work cleanly so the next session resumes in <200 tokens.

1. **Stabilized.** Check `git status` and ensure no half-edited broken files are left unrecorded (stash or WIP commit only if appropriate).
2. **Snapshotted.** Run `kstack state pause --reason "<why>" --next "<exact next step>"` to persist branch, commit, dirty count, and next action into `.kstack/state.json`.
3. **Verified.** Run `kstack state show` to confirm the saved resume card is complete and accurate.

**Reply:** current branch/commit, what is complete, what is in progress, and the exact resume command (`kstack state show`).
