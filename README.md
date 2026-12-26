# Comanda Local

Aplicación web progresiva (móvil y escritorio) para gestionar mesas, comandas por rondas, colas de cocina/barra, inventario por rol, comprobantes Pago Móvil, verificación de pagos jurídicos y cierre de caja en doble moneda (`$` y `Bs`) con tasa BCV manual.

## Modos de operación

- **Equipo en tiempo real (Firebase Auth + Firestore):** autenticación con Google, aprobación de usuarios, turnos (`En turno` / `OFF hoy`), estaciones combinables (Mesero, Bartender, Cocinero, Cobro Soft, Caja Full, Admin/Jefe) y reglas de seguridad en [firestore.rules](firestore.rules).
- **Modo individual sin cuenta (local):** respaldo local en el navegador (`localStorage`) con exportación e importación de respaldos JSON (`schemaVersion: 2`).

## Privacidad en Caja y Mesas

Los montos totales se ocultan por defecto al abrir la app (`**`) con tres modos de visualización:
- **Oculto (`**`):** enmascara totales y montos en pantalla.
- **Parcial:** muestra los montos operativos (Fondo Caja, Deuda, Propinas, Jurídicos pendientes y tickets individuales), manteniendo ocultos Total Cobrado, Total Ventas y desglose por canal.
- **Completa:** muestra el cuadro de cierre completo.

Copiar el cierre para WhatsApp siempre genera los montos reales.

## Desarrollo local

```bash
npm install
npm run dev
```

## Pruebas, lint y compilación

```bash
npm run lint
npm test
npm run build
```
