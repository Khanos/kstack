---
name: recall
description: Reconstruct recent working context cheaply from `.kstack/state.json`, git state, and repo-map.
---

# Recall

Restore working memory without re-reading long chat transcripts.

1. Run `kstack state show --context --live` (replaces separate state, queue, status, and log commands).
2. Return a <=150-token status brief: active goal, live/orphaned workers, freshness, dirty files, and next action.
