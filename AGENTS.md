# AGENTS.md — Comanda Local

Guía compacta para agentes (ahorro de tokens y reglas críticas). Mantener este archivo en **<= 120 líneas**.

## 1. Stack y despliegue

- **Frontend:** React 19 + TypeScript + Vite 8 (PWA móvil y escritorio).
- **Backend:** Firebase Spark free tier (`comanda-local-4da53`, Firestore `(default)` en `us-east1`).
- **GitHub Pages (solo frontend):** cada push a `main` ejecuta `.github/workflows/deploy-pages.yml` (`npm run lint && npm test && npm run build`) y publica en `https://laeoon.github.io/comanda-local/`.
- **Reglas de Firestore (aparte):** el workflow de GitHub Pages **NO** despliega `firestore.rules`.

## 2. Verificación obligatoria antes de push

```bash
npm run lint && npx tsc -b && npm test && npm run build
```

- `oxlint` debe terminar con **0 warnings y 0 errors** (`.oxlintrc.json`: `react/rules-of-hooks`, `react/exhaustive-deps`, `react/only-export-components`).
- Si modificas `firestore.rules`: audita el presupuesto de expresiones (**< 1,000 AST**) antes de liberar:
  - Con `gcloud`: `gcloud alpha firebase security-rules release "cloud.firestore/(default)" --source=firestore.rules --project="comanda-local-4da53" --billing-project="comanda-local-4da53" --quiet`
  - O desde local con Firebase CLI: `npm run deploy:rules`

## 3. Mapa de archivos (ahorro de tokens)

**NO leer completos de golpe**; usar `rg -n` primero y leer solo rangos necesarios:

- `src/App.tsx` (~1.4k líneas) — shell de la app, estado global, permisos, navegación y overlays.
- `firestore.rules` (~1.2k líneas) — seguridad y validación de esquemas.

**Ir directo a estos módulos pequeños por dominio:**

- `src/hooks/` — `useTabActions.ts` (mesas/rondas/colas), `useCheckoutActions.ts` (cobros/parcial/detallado/deudas/jurídicos), `useInventoryActions.ts` (productos/insumos/mermas/bandeja), `useAdminActions.ts` (equipo/turno/respaldos/reset), `actionTypes.ts`.
- `src/styles/` (importados en orden desde `src/index.css`) — `tokens-base.css`, `shell-ui.css`, `comanda.css`, `views-caja.css`, `forms-overlays.css`, `responsive-desktop.css`.
- `src/types.ts` — tipos, canales canónicos (`PaymentChannelId`) y permisos combinables (`getEffectivePermissions`).
- `src/data/accounting.ts` — `MAX_MIXED_PAYMENT_CHANNELS = 3`, balance mixto, `normalizeBalancedAllocations`, `computeClosureSummary` y jurídicos.
- `src/data/storage.ts` — migraciones, sanitización y respaldo local.
- `src/data/menuCatalog.ts` — catálogo base del menú.
- `src/data/starterStock.ts` — actualización idempotente de Tobos por rondas e insumos base de Cocina/Barra.
- `src/firebase/config.ts`, `src/firebase/db.ts`, `src/firebase/useCloudSync.ts` — inicialización, queries acotadas, `mutateOpenTabItemsTx` (transacciones en `openTabs`), `stationAlerts` y listeners.
- `src/components/PaymentCollector.tsx` — cobro (1 canal, mixto máx. 3, deuda, interno/cortesía, propina, Pago Móvil).
- `src/components/EditClosedPaymentSheet.tsx`, `src/components/DetailedSaleSheet.tsx`, `src/components/ItemModifierSheet.tsx`, `src/components/ProductAssignmentSheet.tsx`, `src/components/ProductAvailabilitySheet.tsx`, `src/components/PublicMenuCuratorSheet.tsx` — modales/drawers de cobro, asignación DIY de insumos, detallado, disponibilidad y curación del Menú QR.
- `src/views/CajaView.tsx` + `src/views/caja/` — `CajaCierrePanel.tsx`, `CajaDeudasPanel.tsx`, `CajaJuridicosPanel.tsx`, `CajaTicketsPanel.tsx`, `CajaSheets.tsx`.
- `src/views/ComandaView.tsx` + `src/views/comanda/` — `ComandaStickyBar.tsx`, `ComandaTicketColumn.tsx`, `ComandaCatalogColumn.tsx`, `ComandaCheckoutSheet.tsx`, `SplitTabForm.tsx`, `comandaHelpers.ts`.
- `src/views/` — `MesasView.tsx`, `AjustesView.tsx`, `StockHubView.tsx`, `InventarioView.tsx`, `StationQueueView.tsx`, `BossInboxSheet.tsx`, `TeamManageSection.tsx`, `AuthGateView.tsx`.
- `src/utils/` — `privacy.ts` (enmascarado `**`), `format.ts` (`$`/`Bs`/BCV), `tabSplit.ts` (cobro parcial), `sound.ts`, `backNavigation.ts`, `imageCompress.ts`.
- `public/sw.js` — caché del service worker (`CACHE_NAME`, actual: `comanda-local-v33`).
- `tests/` — 15 archivos / 32 suites (`node --test tests/*.test.ts`).

## 3b. Skills del repo (cargar según tarea)

- `skills/firestore-rules-guard/SKILL.md` — cambios y presupuesto `< 1,000` AST en `firestore.rules`.
- `skills/comanda-pos-invariants/SKILL.md` — invariantes de Caja, Comanda, Stock, privacidad, SW y copy.
- `skills/comanda-v2-workflow/SKILL.md` — flujo por bloques DIY de `PLAN_V2.md` y commits limpios.
- `skills/anti-ai-slop-ui/SKILL.md` — bloqueo de AI slop CSS, etiquetas redundantes, copy de relleno y botones inútiles.

## 4. Invariantes críticas (NO romper)

- **Límite de 1,000 expresiones en Firestore:**
  - Mantener auth de una sola pasada (`profileIs*`) sin repetir lecturas de `users/{uid}`.
  - Evitar `let` ansiosos antes de `hasAll` / checks de existencia.
  - Mantener la rama de solo `bcvRate`/`bcvUpdatedAt` como **primera** en `settings/business` `allow update`.
  - No subir el límite de 3 canales ni validar `items[1..N]` en `closedTabs` sin medir el AST.
- **Pagos mixtos y cuentas en `$0`:** máximo **3 canales simultáneos** (`MAX_MIXED_PAYMENT_CHANNELS = 3`) sincronizado entre `src/data/accounting.ts`, `src/components/PaymentCollector.tsx` y `firestore.rules`. Si `totalUsd === 0 && totalBs === 0`, emitir `payments: []`. Pasar siempre por `normalizeBalancedAllocations` al cobrar, liquidar deudas o editar pagos.
- **Sincronización y consumo interno:** las mutaciones de ítems en `openTabs` usan `mutateOpenTabItemsTx` (`lineKey`/`lineId` estable). Cancelar o reportar merma en Cocina/Barra crea `stationAlerts` y avisa a Caja. Las cuentas con `kind: 'interno'` cerradas como `status: 'voided'` van a `Anuladas / Interno` sin impactar Fondo Caja ni ingresos.
- **Privacidad de montos:** 3 estados (`hidden` `**` por defecto, `partial`, `full`); el texto para WhatsApp siempre genera montos reales.
- **Preferencias por dispositivo:** guardar en `localStorage` (ej. `comanda_local_sidebar_compact_v1`, silencio de alertas en `src/utils/sound.ts`), nunca en `settings/business`.
- **Caché de actualización:** en cambios visibles de UI o lógica, subir `CACHE_NAME` en `public/sw.js` (no hace falta si solo cambia documentación).
- **Layout responsivo:** preservar la barra inferior móvil (`< 960px`); en escritorio/tablet (`>= 960px`) soportar la barra lateral completa (`216px`) y compacta solo íconos (`72px` con `.app-shell.sidebar-compact`).
- **Microcopy en español operativo:** no mostrar términos técnicos en la interfaz (`PWA`, `localStorage`, `schemaVersion`, `offline`, `snapshot`, `JSON`, `demo`, `Caribe`).

## 5. Reglas operativas

- Hacer cambios mínimos y enfocados; no revertir commits ajenos ni hacer `git push --force`.
- No modificar `firebase-applet-config.json` ni leer/exponer credenciales o tokens.
- Actualizar o añadir tests en `tests/` cuando se toque contabilidad, privacidad, roles, migraciones o cobro parcial.
- Si cambias estado de UI con `useEffect`, evita `setState` síncrono dentro del efecto (deriva el valor o usa refs para no generar warnings en `oxlint`).
