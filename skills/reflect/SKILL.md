---
name: reflect
description: Mine a completed session for durable lessons and encode each into a concrete script, lint rule, test, or skill edit.
---

# Reflect

Turn mistakes and friction into structural improvements (*Encode lessons in structure*).

1. Identify 1–3 recurring friction points or mistakes from the session.
2. For each lesson, prefer a deterministic fix (a `kstack deslop` rule, a test, a hook, or a CLI check) over adding more prose.
3. Apply the smallest concrete edit and verify with `kstack skill-ci` and `kstack verify -- npm test`.
