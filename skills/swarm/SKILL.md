---
name: swarm
description: Fan out N parallel workers over disjoint files or independent investigations, drain them, and synthesize one concise report.
---

# Swarm

Parallelize only truly independent workstreams (*Separate before serializing shared state*).

1. Partition work into disjoint slices (files, modules, or review angles) with zero overlapping writes.
2. Assign fast models to exploration/mechanical slices and frontier models to architecture/review slices.
3. Enforce the <=200-token return contract (`status`, `files`, `verification`, `risks`) on every worker.
4. Drain all workers, verify the integrated result with `kstack verify`, and return one unified summary.
