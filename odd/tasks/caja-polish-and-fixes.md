# Comanda Local — Caja Polish & Bugfixes

Branch: `feat/caja-polish-and-fixes` · Delivery: `ask-on-risk` · Checks: `npm run lint`, `npm test`, `npm run build`
Forecast: ~950–1300 authored changed lines across 4 work units (T1–T4) + verification (T5).

## Specs

- **S1 — Accounting, backup v3 fidelity & split-tab `lineId`:**
  User: `"arregla todo eso"`
  - `normalizeBalancedAllocations` must not drop the final payment channel (or its `reference`/`receiptId`) when rounding across 3+ legs causes `prefixUsd >= targetUsd`.
  - `validateAndMigrateState` / sanitizers in `src/data/storage.ts` must preserve v3 fields on backup round-trip and align `shiftCutoffHour` clamp to `0..23`.
  - Splitting a tab must key/move by stable `lineKey` (`lineId` or fallback `${productId}_${idx}`) instead of `productId`.

- **S2 — Atomic stock/receipts, PaymentCollector mixed mode, auth error gate & local sync:**
  User: `"arregla todo eso"`
  - Stock decrements and `+1`/`-1` adjustments use Firestore `runTransaction` clamped to `>= 0`.
  - `PaymentReceipt` documents commit inside the same `writeBatch` as `closedTabs` writes.
  - `PaymentCollector` renders Pago Móvil reference + capture inputs in `mixed` mode and `single`, with async double-tap guards across checkout/settle/edit sheets.
  - `useCloudSync` / `AuthGateView` render a dedicated `profile_error` screen with retry when profile load fails.
  - `handleImportState` replaces `openTabs`/`closedTabs`/`cashFunds`; `handleReportItemWaste` respects station permissions; `handleUpdateProduct` propagates renamed items to `openTabs` in cloud mode; single `loadState()`; local-mode collections persist across reloads; `TeamManageSection` and `BossInboxSheet` stay in sync with prop updates.

- **S3 — Firestore rules hardening, bounded historical queries & debounced writes:**
  User: `"arregla todo eso"`
  - `firestore.rules`: validate all 9 `payments` entries + summed coverage in `hasValidPaidPayments`, and all 20 `paymentChannels` entries in `isValidSettings`.
  - Bound historical Firestore listeners (`closedTabs`, `wasteLogs`, `internalConsumption`, `bossInbox`, `juridicoChecks`, `cashFunds`) using single-field queries (zero composite indexes), plus optional full-history load in Caja `Todo`.
  - Debounce keystroke Firestore writes for `Fondo Caja`, delivery fee, and direct stock inputs (flush on blur/unmount only).
  - Enable `react/exhaustive-deps` in `.oxlintrc.json` and update `README.md`.

- **S4 — Caja polish & 3-state privacy masking:**
  User: `"como que la parte de cuanto se hizo etc no este tan a la vista o por lo menos este en ** con un boton para vista parcial y otro para completa. https://laeoon.github.io/comanda-local/ igual metete y prueba, el modo que quiero pulir mas es el de caja."`
  - Default amount visibility is `'hidden'` (`**`): totals and amounts render masked as `$**` / `** Bs`.
  - Explicit buttons for **Oculto (`**`)**, **Parcial**, and **Completa**, shared across `CajaView` and `MesasView`.
  - Polish `CajaView`: search + filter chips for `Cuentas cerradas`, channel toggle (`Solo con movimiento` / `Ver los 9 canales`), real `closedAt`/`closedByName` shift-close stamp on `cashFunds`, and WhatsApp copy always uses real unmasked totals.

- **S5 — Live verification & independent high-risk review:**
  - Verify built app via Lightpanda against local `vite preview` daemon (Playwright binaries unavailable in environment), clean teardown.
  - Independent read-only verifier over `git diff 911ca91..HEAD` for high-risk T1–T3.

- **S6 — Cobro Parcial ("Pago solo lo mío" sin separar mesa):**
  User: `"4. 5."`
  - Inside `#checkout-sheet`, switch between `Cuenta completa` and `Cobro parcial`.
  - Key selected items by `lineKey` (preserving modifier identity), optional payer name, live partial total (`$` / `Bs`) and remaining open count.
  - `deliveryFeeUsd` is charged ONLY when paying the final remaining items (`isFullClose === true`).
  - Commit partial payment atomically (`paymentReceipts` + `closedTabs` + update `openTabs`, or delete `openTabs` on `isFullClose`) and deduct stock only for the paid items (including bottle-service `mixerDeductions`).

- **S7 — Métricas del turno en `Vista Completa`:**
  User: `"4. 5."`
  - Pure `computeShiftInsights(closedTabs)` + `formatWhatsAppInsightsText(...)` with `avgTicketUsd`, `avgTicketBs`, `totalUnits`, `totalTickets`, `detailedCount`, `peakHourLabel`, and Top 5 products.
  - Rendered inside `CajaView` **strictly only when `amountVisibility === 'full'` and `visibleTabs.length > 0`**, hidden in `Oculto (**)` and `Parcial`.

## Tasks

- [x] **T1** (S1, inline, Risk: item 3): Accounting rounding fix, v3 backup round-trip fidelity, split-tab `lineKey` helper & tests — `1d530ae` (UI wiring in `dc17c1e`)
- [x] **T2** (S2, inline, Risk: items 1 & 3): Atomic stock & receipt writes, PaymentCollector mixed captures, double-tap guards, `profile_error` gate & local persistence fixes — `dc17c1e`
- [x] **T3** (S3, inline, Risk: items 2 & 3): Harden `firestore.rules`, bound historical queries, debounce inputs, oxlint `exhaustive-deps`, update `README.md` — `00dfdcc`
- [x] **T4** (S4, inline, Risk: none): 3-state privacy masking utility + tests, Mesas/Caja controls, Caja UX polish & real shift-close stamp — `b321c3c`
- [x] **T5** (S5, inline + read-only verifier, Risk: Verification Gate): Lightpanda preview check (daemon torn down cleanly) + independent diff review + 3 verifier bug fixes applied (debounce ref cleanup, masked debt cards, preserve `closedAt`/`closedByName` on fund edit)
- [x] **T6** (S6, inline, Risk: items 1 & 3 — atomic Firestore batch & stock deduction): Cobro Parcial ("Pago solo lo mío") pure helper + tests, `partialPayOpenTabAtomicDoc`, `handlePartialPayTab`, and `#checkout-sheet` UI — `b5a7758`
- [x] **T7** (S7, inline, Risk: none): Métricas del turno (`computeShiftInsights` + `formatWhatsAppInsightsText` + tests) and Caja `Vista Completa` insights card — `60e1035`

## Log

- **L1 (user request verbatim):** `"arregla todo eso porque aparte tengo mucho que implementarle aparte, como que la parte de cuanto se hizo etc no este tan a la vista o por lo menos este en ** con un boton para vista parcial y otro para completa. https://laeoon.github.io/comanda-local/ igual metete y prueba, el modo que quiero pulir mas es el de caja."`
- **L2 (setup):** Branched `feat/caja-polish-and-fixes` from `main` (`911ca91`). Playwright Chrome/Chromium missing; Lightpanda available at `/home/laeoon/.local/bin/lightpanda`. Installed `@rolldown/binding-linux-x64-gnu@1.5.1` with `--no-save` because npm skipped the optional native binding. Engram mirror pending (`comanda-local` returned `unknown_project`).
- **L3 (Lightpanda verification):** Served built app on `http://127.0.0.1:4173/`. Verified Mesas defaults to `**` (`Total del turno $** ** Bs`, `Abiertas $**`, `Pagas $**`, `Deuda $**`), Caja defaults to `Oculto (**)` masking all rows, `Parcial` reveals `Fondo Caja` (`$11.00 / 1,100.00 Bs`), `Deuda`, and `Propinas` while masking all 9 channels, `Total Cobrado`, and `Total Ventas`, `Completa` reveals all values, 0 console errors. Daemon killed cleanly and `manage_task list` confirmed zero active tasks.
- **L4 (Independent verifier `c1a1bedc-0f85-4ae7-a384-fc5e158a1705`):** S1 PASS, S2 PASS, S3 FAIL (debounce `useEffect` flushed prematurely on parent re-render due to callback dependency), S4 FAIL (debt cards in `#caja-debts-list` leaked unmasked totals in `hidden` mode; editing `Fondo Caja` on a closed shift dropped `closedAt`/`closedByName`). Fixed all 3 issues in follow-up commit and re-verified `lint` (0 warnings/errors), `test` (34/34), and `build` (clean).
- **L5 (caveats):** Playwright browser binaries unavailable on machine (used Lightpanda instead). Local Firebase/Firestore emulator not run for `firestore.rules` (inspected statically by verifier). `Detallado` mixed Pago Móvil flow verified statically and by build/typecheck, not clicked end-to-end in Lightpanda after teardown.
- **L6 (user request verbatim):** `"4. 5."` (selecting options 4 — Cobro Parcial sin separar mesa — and 5 — Métricas del turno en Vista Completa).
- **L7 (T6/T7 verification):** `lint` 0 warnings/errors (44 files), `test` 39/39 PASS (16 suites), `build` clean. Independent verifier (`b6515f69-2e63-49f4-af1b-fa69f99e6962`) returned **S6 PASS** and **S7 PASS**. Live Lightpanda E2E verified adding Polar Pilsen + Tequeños to `Mesa 1`, partial checkout of Polar Pilsen for `"Carlos"` (`$1.30`, `"1 uds ahora · quedan 1 uds abiertas en Mesa 1"`), `Mesa 1 · Carlos` appearing in Caja masked in `Oculto (**)` with `#caja-shift-insights` absent from DOM in both `Oculto (**)` and `Parcial`, and `#caja-shift-insights` rendering in `Completa` (`Ticket prom. $1.30`, `1 uds`, `10:00 PM – 11:00 PM`, `1. 1× Polar Pilsen $1.30`), 0 console errors. Preview daemon killed cleanly.
