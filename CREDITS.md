# Credits & Attribution

`kstack` is an independent, token-optimized and deterministic-first evolution inspired by **`pstack`**:

- **Original concept, playbooks, and engineering principles:** Lauren Tan (`@poteto`) — `cursor/plugins/pstack` (MIT License)
- **Multi-harness port reference:** `mdsmithaustin/pstack`
- **Deterministic quality gates (`diff`, `tamper`, `guard-bash`, `doc-check`, `diff-cov`, `mutant`, `crap`) & Tier 2 adapters:** Ported and adapted from Sergey Shima — [`smixs/code-quality`](https://github.com/smixs/code-quality) (MIT License)

## What `kstack` changes

1. **Deterministic scripts over LLM willpower:** Playbook routing (`kstack route`), state tracking (`kstack state`), verification filtering (`kstack verify`), diff slop detection (`kstack deslop`), prose linting (`kstack unslop`), and repo orientation (`kstack repo-map`) run as zero-dependency Node.js CLI commands.
2. **Complexity Triage Gate (`kstack triage`):** Tier 0 (trivial) / Tier 1 (standard) / Tier 2 (complex) fast paths so small fixes don't pay full playbook ceremony.
3. **Phase-gated skill loading & compressed runtime skills:** Principles are grouped by phase and loaded only when relevant, cutting per-turn prompt overhead while preserving upstream engineering rigor.
4. **Strict subagent contracts & model tiering:** Subagents return bounded summaries (<=200 tokens) and route mechanical tasks to faster models.
