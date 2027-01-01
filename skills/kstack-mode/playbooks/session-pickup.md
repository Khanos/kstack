# Playbook: Session Pickup

Resume in-flight work cheaply without re-reading the entire repo or history.

1. **Loaded.** Run `kstack state show --context --live` to restore playbook, commit, active workers, freshness, queue, and recent commits in one shot.
2. **Audited.** Verify the reported branch/head/dirty state matches the recorded step.
3. **Resumed.** Continue directly from the first non-completed step in `.kstack/state.json`.

**Reply:** restored state summary and progress on the next step.
