# Playbook: Authoring a Skill

Write or edit a concise, multi-harness `SKILL.md` that encodes deterministic steps in scripts instead of prose.

1. **Audited.** Check whether the behavior belongs in a `kstack` CLI script rather than prose (*No prose*, *Encode lessons in structure*).
2. **Drafted.** Write `skills/<name>/SKILL.md` with YAML frontmatter (`name`, `description`) and terse imperative steps (<300 tokens target).
3. **Validated.** Run `kstack audit-skills` and `kstack unslop skills/<name>/SKILL.md`.
4. **Tested.** Add a trigger case or unit test and run `kstack verify -- npm test`.

**Reply:** skill path, token count from `kstack audit-skills`, and verification result.
