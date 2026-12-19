---
name: recall
description: Reconstruct recent working context cheaply from `.kstack/state.json`, git state, and repo-map.
---

# Recall

Restore working memory without re-reading long chat transcripts.

1. Run `kstack state show`, `kstack queue show`, and `git status -sb`.
2. Inspect `git log -n 5 --oneline` for recent commits.
3. Return a <=150-token status brief: active goal, last verified step, dirty files, and next action.
