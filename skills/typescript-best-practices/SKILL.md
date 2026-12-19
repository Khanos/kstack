---
name: typescript-best-practices
description: Pragmatic TypeScript discipline: strict types, discriminated unions, boundary parsing, and zero `any` leaks.
---

# TypeScript Best Practices

Use types to eliminate runtime bugs, not to show off (*Type-system discipline*).

1. Model states with discriminated unions rather than optional-property bags (`{ loading?, error?, data? }`).
2. Parse/validate untrusted external inputs (`unknown`) at module boundaries; trust internal types.
3. Avoid `any`, unsafe `as` casts, and needless generic indirection. Prefer `satisfies`, `readonly`, and explicit return types on public exports.
4. Gate with `kstack verify -- tsc --noEmit`.
