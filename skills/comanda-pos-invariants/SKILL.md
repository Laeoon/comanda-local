---
name: comanda-pos-invariants
description: "Trigger: Caja, Comanda, Mesas, Stock, privacy **, alerts, sw.js, UI copy. Protect POS invariants and required verification gates."
license: Apache-2.0
metadata:
  author: "Laeoon"
  version: "1.0"
---

## Activation Contract

Load before editing code under `src/views/`, `src/components/`, `src/hooks/`, `src/data/`, `src/utils/`, or `public/sw.js`.

## Hard Rules

- Keep post-checkout neutral state (`selectedTabId = null`); never fall back to `openTabs[0]`.
- Keep `MAX_MIXED_PAYMENT_CHANNELS = 3` synced across `src/data/accounting.ts`, `src/components/PaymentCollector.tsx`, and `firestore.rules`.
- Emit `payments: []` when `totalUsd === 0 && totalBs === 0`; run `normalizeBalancedAllocations` on paid, settle-debt, and edit-payment flows.
- Respect 3-state amount masking (`hidden` `**` default, `partial`, `full`); WhatsApp closure copy always uses real amounts.
- Store per-device preferences (compact sidebar, mute, auto-hide timeout, Wake Lock) in `localStorage`, never in `settings/business`.
- Never show forbidden technical terms in UI copy: `PWA`, `localStorage`, `schemaVersion`, `offline`, `snapshot`, `JSON`, `demo`, `Caribe`.
- Avoid synchronous `setState` inside `useEffect` bodies (`oxlint` enforces zero warnings).
- Bump `CACHE_NAME` in `public/sw.js` and sync `AGENTS.md` on every visible UI or logic change.

## Decision Gates

| Area Changed | Required Check |
|---|---|
| Accounting, split tender, voided debts, privacy, roles | Add or update unit tests in `tests/` |
| UI or logic visible to users | Bump `CACHE_NAME` in `public/sw.js` |
| Effects reacting to async/state changes | Derive value or defer with `setTimeout(..., 0)` / refs |
| Any code change | Run full gate before commit |

## Execution Steps

1. Read `AGENTS.md` and locate exact line ranges via `grep -n` (do not read `App.tsx` or `firestore.rules` whole).
2. Apply minimal, focused changes using existing helpers and Spanish operational copy.
3. Add or update focused unit tests in `tests/`.
4. Run `npm run lint && npx tsc -b && npm test && npm run build`.

## Output Contract

Return:
- Files changed and invariants verified.
- Exact results for `oxlint`, `tsc -b`, `npm test`, and `vite build`.
- New `CACHE_NAME` value when `public/sw.js` changed.

## References

- `AGENTS.md` — compact file map and invariant list.
- `tests/` — unit test suites run via `node --test tests/*.test.ts`.
- `public/sw.js` — service worker cache version and notification click handler.
