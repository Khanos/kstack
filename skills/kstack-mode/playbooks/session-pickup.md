# Playbook: Session Pickup

Resume in-flight work cheaply without re-reading the entire repo or history.

1. **Loaded.** Run `kstack state show` and `kstack repo-map` to restore playbook, commit, and pending steps in <600 tokens.
2. **Audited.** Check `git status` and `git diff --stat` to confirm current checkout matches the recorded step.
3. **Resumed.** Continue directly from the first non-completed step in `.kstack/state.json`.

**Reply:** restored state summary and progress on the next step.
