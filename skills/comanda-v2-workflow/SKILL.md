---
name: comanda-v2-workflow
description: "Trigger: Comanda Local V2, PLAN_V2, Bloque, Hito, DIY inventory, options, QR menu. Run block-by-block V2 delivery cleanly."
license: Apache-2.0
metadata:
  author: "Laeoon"
  version: "1.0"
---

## Activation Contract

Load when implementing, continuing, or auditing any block or milestone listed in `PLAN_V2.md`.

## Hard Rules

- Favor DIY config-driven workflows (staff links stock items, option groups, and choices in UI) over hardcoded recipes or fixed variants.
- Work one deliverable block per commit using Conventional Commits without `Co-Authored-By` or AI attribution.
- Keep tests and doc updates (`PLAN_V2.md`, `AGENTS.md`) in the same commit as the behavior they cover.
- Never `git push` or run `npm run deploy:rules` unless the user explicitly authorizes publishing.
- Keep `AGENTS.md` concise (`<= 120` lines).
- Stop immediately on the first unresolved build/test/rules failure instead of piling speculative fixes.

## Decision Gates

| Situation | Action |
|---|---|
| Unsure about business behavior | Confirm the rule before writing code |
| Block touches `firestore.rules` | Also load `skills/firestore-rules-guard/SKILL.md` |
| Block touches POS UI/logic | Also load `skills/comanda-pos-invariants/SKILL.md` |
| Block passes `lint + tsc + test + build` | Update `PLAN_V2.md` status/commit hash and commit locally |

## Execution Steps

1. Read `AGENTS.md` and the active block in `PLAN_V2.md`.
2. Inspect only target files with `grep -n` and ranged reads.
3. Implement data types, pure helpers, Firestore/local sync, UI, and unit tests for the single block.
4. Bump `public/sw.js` `CACHE_NAME` and sync `AGENTS.md` (keeping `<= 120` lines).
5. Run `npm run lint && npx tsc -b && npm test && npm run build`.
6. Record the completed block and commit hash in `PLAN_V2.md` and commit cleanly.

## Output Contract

Return:
- Completed block name and local commit hash.
- Test suite count and verification command results.
- Whether `git push` or `npm run deploy:rules` awaits user approval.

## References

- `PLAN_V2.md` — active Comanda Local V2 roadmap and confirmed business decisions.
- `AGENTS.md` — file map, invariants, and skill registry.
- `skills/firestore-rules-guard/SKILL.md` — Firestore rules safety workflow.
- `skills/comanda-pos-invariants/SKILL.md` — POS domain invariants and verification gate.
