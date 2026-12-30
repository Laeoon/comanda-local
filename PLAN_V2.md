# Plan Técnico: Comanda Local v2 (PLAY · CAFÉ — Caja First)

> **Base:** `main` en `4b0909d` + Bloque 6 local · SW `comanda-local-v33` · **80/80 tests** (`32 suites`) · `firestore.rules` **actualizadas localmente (pendiente despliegue)** para `showInPublicMenu` y `sortOrder`.

Evolucionar **Comanda Local (PLAY · CAFÉ)** con flujos **DIY sin código** para Cocina y Barra, control real de inventario/tobos/opciones, alertas fuertes por estación, menú público por QR y rol híbrido de Mesero, preservando el historial en Firestore y el tope de **< 1,000 expresiones AST** en `firestore.rules`.

---

## Estado de Ejecución

| Bloque / Hito | Estado | Commit | Notas |
| :--- | :---: | :---: | :--- |
| **Hito 1 — Blindaje Operativo Inmediato** | ✅ Hecho | `b008a13` | `selectedTabId = null` post-cobro, bloqueo toque sin cuenta, filtro `Abiertas` persistido, botón `Respaldo` en Caja. |
| **Hito 2 — Cobro Dividido ("Mitimiti")** | ✅ Hecho | `6f1eba3` | Monto libre, canales repetidos, vuelto automático en efectivo, atajo `÷ 2`, captures por `allocationIndex`. |
| **Hito 3 — Flujo Rápido + Combobox** | ✅ Hecho | `0dcce73` + `e87f369` | `AccountCombobox`, toolbar unificada móvil/escritorio, `Dividido` Banesco PM / Punto Bancamiga. |
| **Hito 4 — Anulación de Deudas (`voided`) + `/auditLogs`** | ✅ Hecho | `fca9878` | Solo Admin/Jefe, `VoidDebtSheet`, exclusión `$0` en cierre/métricas, `/auditLogs` append-only desplegado. |
| **Seguridad Operativa (post-Hito 4)** | ✅ Hecho | `a411de0` | Auto-ocultado `**` por inactividad (2/5/10/Manual), recordatorio de personal en turno al cerrar Caja, modo sin conexión solo en equipos de Caja/Admin. |
| **Skills del Repo** | ✅ Hecho | `2d4f051` + `ff5abe2` | `firestore-rules-guard`, `comanda-pos-invariants`, `comanda-v2-workflow` y `anti-ai-slop-ui` en `skills/`. |
| **Bloque 0 — Alertas Fuertes + Popups + Campanita** | ✅ Hecho | `b68e8da` | Bell fuerte + vibración móvil, popup 5s en PC, pestaña `Alertas` para Caja/equipo (stock bajo e ítems OFF), recordatorio 35s Cocina/Barra, Wake Lock. |
| **Bloque 1 — Inventario DIY + Cascada OFF + Descuento en Ronda** | ✅ Hecho | `88cf2e7` | Insumos `counted` vs `toggle` (Hay/No hay), vínculos DIY `linkedProducts`, apagado en cascada en Comanda y QR, descuento al enviar ronda. |
| **Bloque 2 — Opciones DIY (Hamburguesas/Tequeños) + Tobos por Rondas** | ✅ Hecho | `11f522e` | `optionGroups` editables por Admin/Cocinero/Bartender (sin tocar precios), 5 hamburguesas + Tequeños mixtos, `Tobo x10 ($12)` unificado + `Tobo 10 Solera Verde ($14)` aparte con `pendingTobos`. |
| **Bloque 3 — Menú Público por QR (`?menu=1`)** | ✅ Hecho | `08321bf` | `publicMenu/current` sin datos privados/stock, QR descargable/imprimible en Ajustes. |
| **Bloque 4 — Rol Real del Mesero (Híbrido) + Botón QR** | ✅ Hecho | `a1655fa` | Tras el 1er pedido enviado, Mesero puro solo suma cervezas/tobos y lee estado/tobos. `Mesero + Cobro Soft` mantiene operación libre sin ver cierre de Caja. Botón `QR` en header. |
| **Pulido en Vivo V2 (Menu sin BCV, Buscador PC, Sync, DIY y Cortesía)** | ✅ Hecho | `9f7ac18`, `f3c87ad`, `0f51024`, `271afd8`, `8fcf557` | Menú QR editorial Warm Dim Mode (`$`/`Bs` sin BCV), Sweet Temptations con `Pollo + Chuleta`, buscador PC siempre activo en `Mesas` y `Comanda`, `mutateOpenTabItemsTx` + `stationAlerts`, Merma en Opciones, buscador en Merma/Interno, `kind: 'interno'` → `Anuladas / Interno`, `ProductAssignmentSheet`, Tobos editables, fix desborde de botones en Tobo. |
| **Bloque 5 — Paneles Laterales No Bloqueantes (estilo Detallado)** | ✅ Hecho | `4b0909d` | `BottomSheet` con `variant="drawer"` + `data-panel="drawer"`, `Escape` LIFO, 8 paneles operativos migrados a drawer lateral derecho en `>= 960px` (bottom-sheet en móvil), guardas en `AccountCombobox`, `ComandaStickyBar` y `DetailedSaleSheet`. CI OK. |
| **Bloque 6 — Curación del Menú QR DIY (Visibilidad, Orden y Descripciones)** | ✅ Hecho (local) | pendiente de push y rules | `showInPublicMenu` independiente de Caja ON/OFF, `sortOrder`, `description` editable y drawer `PublicMenuCuratorSheet` (`En QR`/`Oculto`, bulk por categoría, `↑`/`↓`). Requiere desplegar `firestore.rules`. |

---

## Decisiones Confirmadas (Comanda Local V2)

1. **Descuento de insumos:** al **enviar la ronda** a Cocina/Barra (y al cobrar en Detallado), evitando doble descuento al cerrar la cuenta.
2. **Apagado en cascada:** insumos `Hay/No hay` (`toggle`) en OFF apagan automáticamente productos y opciones vinculadas en Comanda y Menú QR. Insumos `Contado` en `0` solo alertan sin bloquear venta.
3. **Retiro de ítems en Caja vs Cocina/Barra:** en Caja/Comanda el botón `−` quita/resta de inmediato y devuelve stock (sin modal bloqueante); **Merma / dañado** vive aparte dentro de **Opciones**. En **Cocina y Barra** (`StationQueueView`), `Cancelar`, `Dañado` y `Devuelto` piden **motivo obligatorio**, restauran stock al cancelar y lanzan alerta en vivo (`stationAlerts`) a Caja. Todas las mutaciones de ítems pasan por `mutateOpenTabItemsTx`.
4. **Opciones DIY:** precargadas para las 5 hamburguesas (`Pollo a la plancha` y `Pollo crispy` separados; `Sweet Temptations` muestra `Pollo + Chuleta`) y Tequeños (x6 mixto). `Tenders` separado con descuento fijo `-1 Tenders` + `-1 Papas fritas`. Cocinero y Bartender editan opciones y vínculos DIY de su estación **sin tocar precios**.
5. **Tobos:** `Tobo x10 ($12)` unificado y `Tobo 10 Solera Verde ($14)` aparte, 100% editables en `InventarioView` leyendo cervezas vivas del catálogo. Descuento por tanda entregada; si pagan antes de `10/10`, pasa a `pendingTobos`.
6. **Alertas:** sonido fuerte + vibración + popup nativo en móvil; popup de **5 segundos** en PC; campanita visible para Caja con avisos de stock bajo, ítems apagados y cancelaciones/mermas de Cocina y Barra.
7. **Mesero híbrido:** tras el 1er pedido enviado, Mesero puro solo suma cervezas/tobos (no edita ni borra ítems enviados); `Mesero + Cobro Soft` mantiene flexibilidad total sin acceso a cierre de Caja.
8. **Menú QR (`?menu=1`):** solo lectura en **Warm Dim Mode** de `PLAY · CAFÉ` (sans geométrica, `#1C1B1A`/`#2A2826`, `#EAE3D2`, `#9C9488`, `#DF5757`, Liquid Glass sticky bar con `mask-image`), precios **`$` y `Bs` sin etiqueta BCV**, cero copy de relleno ni botones inútiles.
9. **Consumo interno / Cortesía:** seleccionable al crear cuenta (`kind: 'interno'`) y en el cobro (`Interno`), descuenta stock y pasa directo a `Caja → Anuladas / Interno` con `$0` impacto en ingresos y Fondo Caja.

---

## Próximos Bloques (Listos para Agente Remoto)

### Bloque 5 — Paneles Laterales No Bloqueantes (estilo Detallado)

**Objetivo:** evitar que los sheets/modales de opciones tapen el centro de la pantalla y frenen la fluidez de Caja en PC (`>= 960px`). Seguir `skills/anti-ai-slop-ui/SKILL.md` y `skills/comanda-pos-invariants/SKILL.md`.

**Archivos objetivo:**
- `src/components/BottomSheet.tsx` — añadir prop opcional `variant?: 'modal' | 'drawer'` (default `'modal'` para no romper confirmaciones destructivas).
- `src/styles/forms-overlays.css` y `src/styles/responsive-desktop.css` — reutilizar y extraer el patrón existente de `.detailed-drawer` (panel derecho fijo `right: 0`, `top: var(--header-h)`, `bottom: 0` en escritorio, ancho `min(92vw, 420px)`, `border-left` hairline, sombra suave, scroll interno independiente). En móvil (`< 960px`) mantener comportamiento bottom-sheet limpio.
- Migrar **paneles operativos** a `variant="drawer"`:
  - `src/components/ItemModifierSheet.tsx`
  - `src/components/ToboDeliverySheet.tsx`
  - `src/views/comanda/ComandaCheckoutSheet.tsx`
  - `src/components/ProductAssignmentSheet.tsx`
  - `src/components/ProductOptionsEditorSheet.tsx`
  - `src/views/StockHubView.tsx` (forms de insumo y merma/consumo interno)
  - `src/components/ProductAvailabilitySheet.tsx`
  - `src/views/BossInboxSheet.tsx`
- Mantener como **`modal` centrado** las confirmaciones críticas/destructivas (`VoidDebtSheet`, confirmar borrar cuenta, confirmar eliminar producto, `BcvRateSheet` si es rápido).
- **Interacción y teclado:**
  - Marcar el contenedor del drawer con `data-panel="drawer"` (o `role="dialog"`) sin bloquear clicks al resto de la pantalla en desktop (`pointer-events` solo en el panel, sin backdrop oscuro bloqueante).
  - Asegurar que `AccountCombobox.tsx` y `ComandaStickyBar.tsx` respeten un drawer abierto y NO roben teclas cuando el usuario escribe en inputs dentro del panel lateral.
  - Evitar superposición con `DetailedSaleSheet` (si se abre un drawer operativo con Detallado abierto, minimizar Detallado o apilar con foco claro y `Escape` / botón Atrás vía `pushBackOverlay`).
- **Verificación:**
  - Subir `CACHE_NAME` en `public/sw.js` y actualizar `AGENTS.md` (`<= 120` líneas).
  - Ejecutar `npm run lint && npx tsc -b && npm test && npm run build`.
  - Probar en PC: abrir `Opciones`, `Tobo`, `Insumos` y `Cobrar` mientras se sigue viendo el ticket y la lista de mesas a la izquierda.

### Bloque 6 — Curación del Menú QR (Orden y Descripciones)

**Objetivo:** permitir desde la UI (sin código) ordenar los productos y editar sus descripciones cortas en `PLAY · CAFÉ`.

**Archivos objetivo:**
- `src/types.ts` — agregar `sortOrder?: number` opcional a `Product`.
- `src/views/InventarioView.tsx` — campos editables de `Descripción corta (menú QR)` y `Orden` en el formulario de producto (Admin).
- `src/data/publicMenu.ts` y `src/views/PublicMenuView.tsx` — ordenar items por `sortOrder` ascendente (luego alfabético) y conservar estética editorial Warm Dim Mode sin relleno.
- `firestore.rules` (solo si se persiste `sortOrder`): agregar `'sortOrder'` a `hasOnly` de `isValidProduct` con rango acotado (`isOptionalNumberRange(data, 'sortOrder', 0, 9999)`), manteniendo `< 1,000` expresiones AST; **requiere `npm run deploy:rules` tras aprobación explícita**.
- **Verificación:** unit test en `tests/publicMenuQr.test.ts` validando ordenamiento y proyección de `description`, bump de `CACHE_NAME` y gate completo.

---

## Invariantes Críticas

- Leer `AGENTS.md` y las skills en `skills/*/SKILL.md` (incluida `skills/anti-ai-slop-ui/SKILL.md`) antes de editar.
- Presupuesto `firestore.rules`: **< 1,000 expresiones AST**, auth de una sola pasada (`profileIs*`), sin `let` ansiosos, rama rápida `bcvRate` primero en `settings/business`.
- Subir `CACHE_NAME` en `public/sw.js` en cada bloque de código y mantener `AGENTS.md <= 120` líneas.
- Microcopy en español operativo (prohibido en UI: `PWA`, `localStorage`, `schemaVersion`, `offline`, `snapshot`, `JSON`, `demo`, `Caribe`).
- Gate obligatorio antes de commit: `npm run lint && npx tsc -b && npm test && npm run build`.
- No ejecutar `git push` ni `npm run deploy:rules` sin aprobación explícita.
