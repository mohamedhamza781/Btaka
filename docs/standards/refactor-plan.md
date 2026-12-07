# Refactoring Plan — Batka Modular Boundaries & Strangler Guidelines

Goal: Keep domain modules (`orders`, `pricing`, `payments`, `dispatch`, `support`, `iam`) decoupled, readable, and strictly aligned with `docs/foundation/03-domain.md` glossary terms. Behavior changes are NOT part of pure refactoring steps.

| Step | What                                                                 | Proven by                                              | Status  |
| ---- | -------------------------------------------------------------------- | ------------------------------------------------------ | ------- |
| 0    | Characterization tests on existing behavior before any structural edit | Characterization suite passes on untouched code        | pending |
| 1    | Extract pure domain logic behind explicit `Port` interfaces          | Same tests pass against new module boundary            | pending |
| 2    | Delegate legacy/adapter callers to the new domain service            | Same tests pass with callers unchanged                 | pending |
| 3    | Remove obsolete entry points and verify zero cross-module leaks      | Architecture boundary tests + `npm run check` pass     | pending |

## Guidelines

- Never mix behavior changes with structural refactoring in the same commit.
- Any ambiguous operational rule discovered while refactoring (e.g., pricing edge cases, retry fee policy, retention periods) must be documented as an open question for Operations Lead rather than guessed in code.
