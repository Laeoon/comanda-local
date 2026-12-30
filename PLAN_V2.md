# Plan Técnico: Comanda Local v2 (PLAY · CAFÉ — Caja First)

> **Base:** `main` en `a411de0` · SW `comanda-local-v23` · **55/55 tests** (`21 suites`) · `firestore.rules` desplegadas en `comanda-local-4da53` (ruleset `86f8ca27-2da8-4f10-a021-2eee563ee176`).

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
| **Skills del Repo** | ✅ Hecho | `2d4f051` | `firestore-rules-guard`, `comanda-pos-invariants`, `comanda-v2-workflow` en `skills/`. |
| **Bloque 0 — Alertas Fuertes + Popups + Campanita** | ✅ Hecho | `b68e8da` | Bell fuerte + vibración móvil, popup 5s en PC, pestaña `Alertas` para Caja/equipo (stock bajo e ítems OFF), recordatorio 35s Cocina/Barra, Wake Lock. |
| **Bloque 1 — Inventario DIY + Cascada OFF + Descuento en Ronda** | ✅ Hecho | `88cf2e7` | Insumos `counted` vs `toggle` (Hay/No hay), vínculos DIY `linkedProducts`, apagado en cascada en Comanda y QR, descuento al enviar ronda + diálogo Error vs Merma al borrar ítem enviado. |
| **Bloque 2 — Opciones DIY (Hamburguesas/Tequeños) + Tobos por Rondas** | ✅ Hecho | `11f522e` | `optionGroups` editables por Admin/Cocinero/Bartender (sin tocar precios), 5 hamburguesas (Pan + proteínas) + Tequeños mixtos (Queso, Pepperoni, Chistorra, Tocineta), `Tobo x10 ($12)` unificado + `Tobo 10 Solera Verde ($14)` aparte con `pendingTobos` post-pago. |
| **Bloque 3 — Menú Público por QR (`?menu=1`)** | ✅ Hecho | `08321bf` | `publicMenu/current` sin datos privados/stock, logo `PLAY · CAFÉ`, descripción corta, opciones en vivo, `$`/`Bs` BCV, QR descargable/imprimible en Ajustes. |
| **Bloque 4 — Rol Real del Mesero (Híbrido) + Botón QR** | ✅ Hecho | — | Tras el 1er pedido enviado, Mesero puro solo suma cervezas/tobos y lee estado/tobos (sin borrar/editar lo enviado). `Mesero + Cobro Soft` mantiene operación libre sin ver cierre de Caja. Botón `QR Menú` en header. |

---

## Decisiones Confirmadas (Comanda Local V2)

1. **Descuento de insumos:** al **enviar la ronda** a Cocina/Barra (y al cobrar en Detallado), evitando doble descuento al cerrar la cuenta.
2. **Apagado en cascada:** insumos `Hay/No hay` (`toggle`) en OFF apagan automáticamente productos y opciones vinculadas en Comanda y Menú QR. Insumos `Contado` en `0` solo alertan sin bloquear venta.
3. **Borrado de ítem ya enviado:** preguntar `"¿Error antes de preparar (devolver al stock) o ya preparado/dañado (registrar merma)?"`.
4. **Opciones DIY:** precargadas para las 5 hamburguesas y Tequeños (x6 libre hasta ración configurable). Cocinero y Bartender editan opciones de su estación **sin tocar precios**.
5. **Tobos:** unificar los de `$12` en `"Tobo x10 ($12)"` y dejar `"Tobo 10 Solera Verde ($14)"` aparte. Descuento por cada tanda entregada; si pagan antes de `10/10`, pasa a `pendingTobos` visible en Barra/Mesas.
6. **Alertas:** sonido fuerte + vibración + popup nativo en móvil; popup de **5 segundos** en PC; campanita visible para Caja con avisos de stock bajo y productos apagados.
7. **Mesero híbrido:** tras el 1er pedido enviado, Mesero puro solo suma cervezas/tobos (no edita ni borra ítems enviados); `Mesero + Cobro Soft` mantiene flexibilidad total sin acceso a cierre de Caja.
8. **Menú QR:** solo lectura (`?menu=1`), logo `PLAY · CAFÉ`, descripción corta, disponibilidad en vivo y precios `$`/`Bs` desde `publicMenu/current`.

---

## Invariantes Críticas

- Leer `AGENTS.md` y las skills en `skills/*/SKILL.md` antes de editar.
- Presupuesto `firestore.rules`: **< 1,000 expresiones AST**, auth de una sola pasada (`profileIs*`), sin `let` ansiosos, rama rápida `bcvRate` primero en `settings/business`.
- Subir `CACHE_NAME` en `public/sw.js` en cada bloque de código y mantener `AGENTS.md <= 120` líneas.
- Microcopy en español operativo (prohibido en UI: `PWA`, `localStorage`, `schemaVersion`, `offline`, `snapshot`, `JSON`, `demo`, `Caribe`).
- Gate obligatorio antes de commit: `npm run lint && npx tsc -b && npm test && npm run build`.
- No ejecutar `git push` ni `npm run deploy:rules` sin aprobación explícita.
