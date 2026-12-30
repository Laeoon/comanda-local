# Plan Técnico: Comanda Local v2 (PLAY · CAFÉ — Caja First)

> **Estado actual:** `main` en `fca9878` · SW `comanda-local-v22` · **50/50 tests** (`9 suites`) · `firestore.rules` desplegadas y verificadas en `comanda-local-4da53` (ruleset `86f8ca27-2da8-4f10-a021-2eee563ee176`).

Evolucionar **Comanda Local (PLAY · CAFÉ)** priorizando la seguridad operativa de **Caja**, el **Cobro Dividido por Monto Libre ("Mitimiti" / Multi-Tender Bimoneda)**, la velocidad del mostrador/mesas y la configuración dinámica sin código, preservando 100% del historial en Firestore y el presupuesto de **< 1,000 expresiones AST** en `firestore.rules`.

---

## Estado de Ejecución

| Hito | Estado | Commit | Notas |
| :--- | :---: | :---: | :--- |
| **Hito 1 — Blindaje Operativo Inmediato** | ✅ Hecho | `b008a13` | Estado neutral post-cobro (`selectedTabId = null`), bloqueo de toque accidental sin cuenta (Toast), filtro `Abiertas` por defecto persistido en `sessionStorage`, botón rápido `Respaldo` en Caja. |
| **Hito 2 — Cobro Dividido ("Mitimiti" / Multi-Tender)** | ✅ Hecho | `6f1eba3` | `evaluateSplitTenderBalance` + `finalizeSplitTenderAllocations`, canales repetidos, vuelto automático en efectivo (neto en Caja), atajo `÷ 2`, `Completar resto`, captures por `allocationIndex`, 7 tests en `tests/splitTender.test.ts`. |
| **Hito 3 — Flujo Rápido (Unified Toolbar + Search-to-Create)** | ✅ Hecho | `0dcce73` + `e87f369` | `AccountCombobox` sin acentos/mayúsculas (`Enter` crea), toolbar unificada en `MesasView` y `ComandaStickyBar`, fix de cascada móvil en 2 filas (`>= 44×44px`). Fix en `Dividido`: arranca en `0` con **Pago Móvil Banesco** arriba y **Punto Bancamiga** abajo. |
| **Hito 4 — Anulación de Deudas (`voided`) + `/auditLogs`** | ✅ Hecho | `fca9878` | Solo Admin/Jefe, `VoidDebtSheet` con chips rápidos, exclusión total (`$0`) en `computeClosureSummary` y `computeShiftInsights`, batch atómico con `/auditLogs` append-only (`update/delete: if false`), 3 tests en `tests/voidDebt.test.ts`. `firestore.rules` desplegadas y probadas (7/7 en vivo). |
| **Hito 5 — Panel Admin Config-Driven (Canales Dinámicos + PIN Auto-Lock)** | ⏳ Pendiente | — | Siguiente paso al retomar en PC. |
| **Hito 6 — Checklist de Cierre por Área + Arqueo Opcional** | ⏳ Pendiente | — | Último hito del plan v2. |

---

## Decisiones Confirmadas

1. **Anular deudas (`status: 'voided'`):** Opción A — **solo Admin / Jefe**, dejando registro inmutable en `/auditLogs`.
2. **PIN + auto-bloqueo:** Incluir switch **"Requerir PIN también en esta cuenta"** (dispositivo del dueño / compartido) con opciones de inactividad **5 / 10 / 15 min (default 10 min)**.
3. **Branding / Logo:** Solo **nombre + subtítulo editable** junto al isotipo SVG `PLAY · CAFÉ` (sin subida de imagen base64).
4. **Hito 1 (toque de producto sin cuenta):** Si `selectedTabId === null`, **NO crear cuenta automática**; mostrar Toast `"Selecciona o crea una cuenta primero."`.
5. **Hito 2 (`Dividido`):** Arranca en `0` con **Pago Móvil Banesco (`banesco_personal`)** arriba y **Punto Bancamiga (`punto_bancamiga`)** abajo (efectivo `$` sigue disponible como opción).

---

## 1. Diagnóstico del Codebase y Arquitectura

| Área | Estado / Choque | Riesgo | Enfoque |
| :--- | :--- | :---: | :--- |
| **1.1 Neutral Selection State** | Resuelto en `useCheckoutActions.ts`, `useTabActions.ts`, `App.tsx`, `ComandaView.tsx`, `ComandaTicketColumn.tsx`. | 🟢 Resuelto | Sin fallback `?? openTabs[0]`. |
| **1.2 Cobro Dividido ("Mitimiti")** | Resuelto en `accounting.ts`, `PaymentCollector.tsx`, `useCheckoutActions.ts`. | 🟢 Resuelto | Mantiene compatibilidad con `payments.size() <= 3` en Firestore; consolida líneas repetidas si hay `> 3`. |
| **1.3 Anulación de deudas (`voided`)** | Resuelto en `types.ts`, `accounting.ts`, `storage.ts`, `db.ts`, `VoidDebtSheet.tsx`, `firestore.rules`. | 🟢 Resuelto | Colección `/auditLogs` estrictamente append-only ya desplegada. |
| **1.4 Mesas `Abiertas` + Persistencia** | Resuelto en `App.tsx` y `MesasView.tsx`. | 🟢 Resuelto | Persistido en `sessionStorage` (`comanda_local_mesas_filter_v1`). |
| **2. Toolbar Unificada + Search-to-Create** | Resuelto en `AccountCombobox.tsx`, `MesasView.tsx`, `ComandaStickyBar.tsx`, `comanda.css`, `responsive-desktop.css`. | 🟢 Resuelto | 2 filas limpias en `< 960px`, 1 fila en `>= 960px`. |
| **3.1 Canales dinámicos + `archived: true`** | 9 IDs fijos hardcodeados en `PaymentChannelId`, `PAGO_MOVIL_CHANNEL_IDS`, `JURIDICO_CHANNEL_IDS` (`src/types.ts`), `CANONICAL_PAYMENT_CHANNELS` (`src/data/accounting.ts`), `sanitizePaymentChannels` (`src/data/storage.ts`) y regex cerrada + validación `c[0]..c[8]` en `firestore.rules`. | 🔴 Alto | Conservar los 9 IDs históricos intactos, abrir `PaymentChannelId` a slugs `^[a-z0-9_]{2,40}$`, añadir campos opcionales (`type`, `isJuridico`, `order`, `archived`) y sumar dinámicamente cualquier canal histórico en `computeClosureSummary` usando `labelSnapshot`. |
| **3.2 Personalización + Export** | `AjustesView.tsx` ya tiene nombre, tema, corte de turno, tasa BCV, canales ON/OFF + renombrado y Export/Import. `CajaView.tsx` ya tiene botón `Respaldo`. | 🟢 Bajo | Añadir CRUD/orden/archivo de canales, subtítulo de branding, motivos de anulación configurables y plantilla del checklist. |
| **3.3 Seguridad 2 capas (PIN Idle Lock)** | `firestore.rules` ya tiene RBAC por estaciones y `settings/adminSecurity` guarda `adminPin`, `/auditLogs` ya está creado. Falta exigir PIN en la cuenta del dueño cuando el switch esté activo + timer de inactividad. | 🟡 Medio | Guardar `pinTimeoutMinutes` (`5 | 10 | 15`, default `10`) y switch en `settings/operations` (o preferencia local/doc según corresponda); mostrar visor compacto de `/auditLogs` en Ajustes. |
| **4. Checklist de Cierre + Arqueo Opcional** | `cashFunds/{dayKey}` solo guarda `{ usd, bs, closedAt?, closedByName? }` con `hasOnly(...)` estricto. | 🟡 Medio | **No sobrecargar `cashFunds/{dayKey}`.** Usar colección dedicada `shiftClosures/{dayKey}` + plantilla en `settings/operations`. |

```mermaid
flowchart LR
  subgraph UI["Flujo de Cobro & Caja"]
    PC["PaymentCollector\n(1 canal | Dividido / Mitimiti |\nVuelto en efectivo | Deuda)"]
    CS["ComandaCheckoutSheet\n(Cuenta completa | Cobro parcial)"]
    AC["AccountCombobox\n(Search-to-Create)"]
  end

  subgraph Firestore["Firestore (Spark — < 1,000 AST)"]
    SB["settings/business\n(BCV, nombre, tema, corte,\npaymentChannels dinámicos)"]
    SO["settings/operations\n(voidReasonPresets,\nchecklistTemplate, pinTimeout,\nbrandingSubtitle)"]
    AS["settings/adminSecurity\n(adminPin — solo Admin)"]
    CF["cashFunds/{dayKey}\n(Fondo Caja intacto)"]
    SC["shiftClosures/{dayKey}\n(Checklist por área +\nArqueo opcional + nota)"]
    CT["closedTabs/{tabId}\n(paid | debt | voided)"]
    AL["auditLogs/{logId}\n(append-only: update/delete=false)"]
  end

  CS --> PC
  PC --> CT
  UI --> CF
  UI --> SC
  UI --> AL
  UI --> SB
  UI --> SO
  UI --> AS
```

### Invariantes críticas para no romper nada al retomar
- Leer `AGENTS.md` antes de editar.
- **Límite de 1,000 expresiones AST en `firestore.rules`:** al pasar a canales dinámicos en Hito 5, reemplazar `hasValidChannels9` + `validChannelAt(0..7)` por validación de lista acotada (`size() >= 1 && size() <= 20`) + `isValidChannelId` con regex `^[a-z0-9_]{2,40}$` libera ~250 expresiones AST.
- Guardar `voidReasonPresets`, `checklistTemplate`, `pinTimeoutMinutes` y `businessSubtitle` en `settings/operations` para mantener intacta la rama rápida de `bcvRate` en `settings/business`.
- **Nunca sobrecargar `cashFunds/{dayKey}`**: usar `shiftClosures/{dayKey}`.
- En cambios visibles de UI/lógica, subir `CACHE_NAME` en `public/sw.js` (actual: `comanda-local-v22`) y actualizar `AGENTS.md`.
- Microcopy en español operativo (no mostrar `PWA`, `localStorage`, `schemaVersion`, `offline`, `snapshot`, `JSON`, `demo`, `Caribe` en UI).

---

## 2. Trabajo Pendiente (Hitos 5 y 6)

### Hito 5 — Panel Admin Config-Driven (Canales Dinámicos + Branding + PIN Auto-Lock)
**Objetivo:** administrar canales, motivos de anulación, subtítulo de branding y bloqueo automático del PIN desde Firestore sin tocar código.

- **`src/types.ts`, `src/data/accounting.ts`, `src/data/storage.ts`, `src/components/PaymentCollector.tsx`, `src/components/EditClosedPaymentSheet.tsx`:**
  - Abrir `PaymentChannelId` a `string` (slug `^[a-z0-9_]{2,40}$`), mantener los 9 canales históricos intactos como default.
  - Añadir campos opcionales en `PaymentChannelConfig`: `type?: 'efectivo' | 'punto' | 'pago_movil' | 'transferencia' | 'otro'`, `isJuridico?: boolean`, `order?: number`, `archived?: boolean`.
  - Ocultar canales con `archived: true` en las pantallas de cobro, pero conservarlos y sumarlos correctamente en `computeClosureSummary` / cierres históricos / `extractJuridicoPayments`.
  - Reemplazar usos rígidos de `PAGO_MOVIL_CHANNEL_IDS`, `JURIDICO_CHANNEL_IDS` e `isCashPaymentChannel` por helpers que lean `type` / `isJuridico` con fallback retrocompatible por ID histórico.
  - Añadir tipo `OperationsSettings` (`voidReasonPresets`, `brandingSubtitle`, `requirePinOnOwnerDevice`, `pinIdleTimeoutMinutes: 5 | 10 | 15`, `checklistTemplate`).
- **`firestore.rules` & `src/firebase/db.ts`:**
  - Cambiar `isValidChannelId` a regex `^[a-z0-9_]{2,40}$` y simplificar `isValidSettingsChannels` (ganando margen AST).
  - Evaluar (midiendo AST) si subir `MAX_MIXED_PAYMENT_CHANNELS` de `3` a `4` o `5`.
  - Añadir reglas para `settings/operations` (get: staff activo; create/update: Boss/Admin; list/delete: denied).
  - Compilar y desplegar `firestore.rules` en `comanda-local-4da53` y probar con la API `:test`.
- **UI:**
  - `[NEW] src/views/ajustes/PaymentChannelsManager.tsx`: CRUD de canales (nombre, moneda `USD`/`Bs`, tipo, jurídico, orden, visibilidad ON/OFF y archivar `archived: true` — **nunca hard-delete**).
  - `[MODIFY] src/views/AjustesView.tsx`: sección de branding (nombre + subtítulo junto al isotipo SVG `PLAY · CAFÉ`), editor de motivos de anulación, switch **"Requerir PIN también en esta cuenta"** + selector `5 / 10 / 15 min` (default `10 min`), y visor compacto de `/auditLogs`.
  - `[MODIFY] src/App.tsx`: hook/timer de inactividad para re-bloquear acciones Admin tras 5/10/15 min sin frenar cobros diarios; pasar `voidReasonPresets` a `VoidDebtSheet` y `brandingSubtitle` al header.
  - Registrar cambios de canales / `Fondo Caja` / ajustes en `/auditLogs`.
- **Pruebas:**
  - `[NEW] tests/dynamicChannels.test.ts`: cierres con canales nuevos, archivados con historial, jurídicos dinámicos y migración de respaldos.

### Hito 6 — Checklist de Cierre por Área + Arqueo Opcional
**Objetivo:** estandarizar el cierre de turno (`Caja`, `Barra`, `Cocina`, `Salón`) y detectar sobrantes/faltantes.

- **`[NEW] src/views/caja/ShiftChecklistSheet.tsx` & `src/views/caja/ShiftArqueoPanel.tsx`:**
  - Checklist por área (`Caja`, `Barra`, `Cocina`, `Salón`) con ítems configurables desde Admin (`obligatorios` vs. `opcionales`), progreso por área, timestamp/usuario y nota rápida de pendientes.
  - Arqueo de cierre opcional (`Esperado vs. Contado`) por canal con cálculo en vivo de sobrante/faltante.
- **`src/data/accounting.ts`, `src/views/caja/CajaCierrePanel.tsx`, `firestore.rules`, `src/firebase/db.ts`:**
  - Persistir en colección dedicada `shiftClosures/{dayKey}` (sin tocar `cashFunds/{dayKey}`).
  - Anexar resumen compacto del checklist y arqueo al botón **"Copiar cierre para WhatsApp"** (`formatWhatsAppClosureText`).
- **Pruebas:**
  - `[NEW] tests/shiftClosure.test.ts`: cálculos de sobrante/faltante de arqueo y formato WhatsApp con checklist/arqueo.

---

## 3. Verificación antes de cada commit/push

```bash
npm run lint && npx tsc -b && npm test && npm run build
```

- `oxlint`: **0 warnings y 0 errors**.
- `npm test`: las **50 pruebas existentes** + las nuevas suites (`dynamicChannels.test.ts`, `shiftClosure.test.ts`).
- `firestore.rules`: validar compilación (< 1,000 expresiones AST) y casos `:test` antes de desplegar en `comanda-local-4da53`.
- Deploy de app: push a `main` dispara `.github/workflows/deploy-pages.yml` → https://laeoon.github.io/comanda-local/.

### Validación manual pendiente al retomar
1. **Hito 5:** crear canal nuevo (`Zelle`), cobrar, archivarlo → desaparece del cobro y permanece en el cierre histórico; validar switch y auto-bloqueo del PIN por inactividad.
2. **Hito 6:** completar checklist por área + arqueo opcional con sobrante/faltante y verificar el texto copiado para WhatsApp.
