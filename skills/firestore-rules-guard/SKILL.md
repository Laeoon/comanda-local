---
name: firestore-rules-guard
description: "Trigger: firestore.rules, Firestore schema, new collection, deploy:rules, permission-denied. Guard the 1000-AST budget and safe rules changes."
license: Apache-2.0
metadata:
  author: "Laeoon"
  version: "1.0"
---

## Activation Contract

Load before editing `firestore.rules`, adding Firestore collections/fields, changing role permissions in rules, or running `npm run deploy:rules`.

## Hard Rules

- Keep every rule evaluation strictly below Firestore's **1,000-expression AST cap**.
- Reuse single-pass auth helpers (`profileIs*`) — never trigger repeated `get(userDocPath(...))` reads in one path.
- Never place eager `let` bindings before `hasAll` or existence checks.
- Keep the `bcvRate`/`bcvUpdatedAt`-only branch **first** inside `settings/business` `allow update`.
- Never allow clients to mutate `auditLogs`, `totalUsd`/`totalBs`/`bcvRateSnapshot` on `closedTabs`, or prices (`precioUsd`) from non-admin stations.
- Never deploy `firestore.rules` without explicit user confirmation; GitHub Pages deploys frontend only.

## Decision Gates

| Change | Rule Action |
|---|---|
| New field on existing doc | Add to `hasOnly`, validate type/range/size without looping lists |
| New collection | Define minimal `isValid*`, restrict `list`/`delete`, avoid eager `let` |
| Non-admin station update | Restrict `affectedKeys().hasOnly([...])` and bound numeric deltas |
| Ready to release rules | Wait for user OK, then run `npm run deploy:rules` (never assume Pages did it) |

## Execution Steps

1. Inspect only the affected helper and `match` block in `firestore.rules` with `grep -n`.
2. Make the smallest schema/RBAC edit reusing existing helpers (`isOptionalBool`, `isOptionalListMax`, `isNonEmptyString`).
3. Verify affected app code writes only allowlisted keys and strips `undefined`.
4. Run `npm run lint && npx tsc -b && npm test && npm run build`.
5. Note in the summary that `firestore.rules` changed and requires `npm run deploy:rules` after user approval.

## Output Contract

Return:
- Modified `match` blocks and helper functions.
- Confirmation of single-pass auth, no eager `let`, and bounded list/delta checks.
- Explicit reminder if `npm run deploy:rules` is pending user approval.

## References

- `AGENTS.md` — repository invariants and critical rule constraints.
- `firestore.rules` — source of truth for collections, schemas, and RBAC matrix.
- `package.json` — defines `deploy:rules` script.
