---
name: interrogate
description: Resolve high-leverage ambiguities before building. Use when requirements, UX, or architectural tradeoffs are contested or underspecified.
---

# Interrogate

Ask only questions that change the implementation.

1. Identify the 2–5 decisions that would cause rework if guessed wrong.
2. For each question, propose a concrete **recommended default** and state the tradeoff in one line.
3. Never ask about reversible implementation details you can decide yourself.
4. Record settled answers via `kstack state note` only when an active write session exists (never in read-only `alignment`).
