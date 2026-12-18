## Historia de Usuario

| # | Rol | Tarea | Motivo | Criterios de Aceptación | Criterios de Seguridad |
|---|---|---|---|---|---|
| 1 | Desarrollador de reportes / Mantenedor de la plataforma | Como desarrollador, quiero que `GET /api/v1/admin/reports/cash-cut` rechace con `409` los exports PDF/XLSX cuyo detalle exceda el tope de filas del formato, para no pagar el costo de `renderToBuffer`/`buildCashCutWorkbook` sobre un dataset sin techo en sucursales o rangos de mucho volumen | El corte de caja es uno de los dos únicos reportes exportables del sistema sin el guard `report-export-limits`; `renderToBuffer` mide 700–880 ms por cada 1 000 filas (el mayor consumidor de CPU del informe), y hoy ese costo se paga íntegro sin límite | - `?format=pdf` con `dto.rows.length` ≤ `PDF_ROW_LIMIT` (ej. exactamente 2 000) responde `200 application/pdf`<br>- `?format=pdf` con `dto.rows.length` > `PDF_ROW_LIMIT` responde `409 {"error":"ReportTooLarge","limit":<PDF_ROW_LIMIT>,"format":"pdf"}` sin invocar `renderToBuffer`; si además `rows.length` ≤ `XLSX_ROW_LIMIT` incluye `"suggestion":"xlsx"`<br>- `?format=xlsx` con `dto.rows.length` > `XLSX_ROW_LIMIT` (10 000) responde `409` sin `suggestion`, sin invocar `buildCashCutWorkbook`<br>- `?format=json` (o sin `format`) ignora el chequeo y sigue devolviendo todas las filas sin límite, igual que hoy<br>- El chequeo usa exclusivamente `exportRowLimit`/`reportTooLargeResponse` de `src/shared/infrastructure/http/exportLimits.ts` — ningún literal de tope nuevo en `ReportsController`<br>- `CashCutAssembler`, el `where` de `PrismaCashCutRepository.findRows` y los totales/`byPaymentMethod` no cambian de comportamiento | - El chequeo corre después de `requirePermission(reports:cash_cut_read)`, la validación Zod y `resolveScopedBranchId` — nunca antes, para no filtrar el conteo de filas a un usuario sin permiso o fuera de su sucursal<br>- El cuerpo del `409` no expone filas del dataset, el conteo exacto ni rutas internas, igual que el resto de reportes con este guard<br>- Un usuario sin `branches:access_all` sigue limitado a `branch_id = x-user-branch-id`; el tope se evalúa sobre el dataset ya acotado por ese scoping, no sobre el total global |
| 2 | Desarrollador de reportes / Mantenedor de la plataforma | Como desarrollador, quiero que `GET /api/v1/admin/reports/sales-cut` rechace con `409` los exports PDF/XLSX cuyo `salesList` (detalle ticket-por-ticket) exceda el tope de filas del formato, para no pagar el costo de `renderToBuffer`/`buildSalesCutWorkbook` sobre un dataset sin techo | Mismo riesgo que el corte de caja: `salesList` es el único `findMany` sin límite del repositorio (confirmado en revisión del informe, §8.3) y escala con el volumen de ventas del periodo, a diferencia de los desgloses (`byDay`, `byProduct`, etc.) que ya agregan en SQL y permanecen pequeños | - `?format=pdf` con `dto.salesList.length` ≤ `PDF_ROW_LIMIT` responde `200 application/pdf`<br>- `?format=pdf` con `dto.salesList.length` > `PDF_ROW_LIMIT` responde `409 {"error":"ReportTooLarge","limit":<PDF_ROW_LIMIT>,"format":"pdf"}` sin invocar `renderToBuffer`; incluye `"suggestion":"xlsx"` cuando `salesList.length` ≤ `XLSX_ROW_LIMIT`<br>- `?format=xlsx` con `dto.salesList.length` > `XLSX_ROW_LIMIT` responde `409` sin `suggestion`, sin invocar `buildSalesCutWorkbook`<br>- El tope se evalúa sólo sobre `salesList`, nunca sobre `byDay`/`byCashier`/`byBranch`/`byDepartment`/`byProduct` — esos desgloses conservan su "sin límite artificial de filas" ya especificado en `sales-cut-api`<br>- `?format=json` (o sin `format`) no cambia: `salesList` completo, sin límite<br>- `SalesCutAssembler` y las queries `$queryRaw`/`aggregate`/`groupBy` del repositorio no cambian de comportamiento | - El chequeo corre después de `requirePermission(reports:sales_cut_read)`, validación y `resolveScopedBranchId` — nunca antes<br>- El `409` no expone filas, el conteo exacto ni rutas internas<br>- El tope se evalúa sobre `salesList` ya acotado por branch scoping (sin `branches:access_all`, sólo `branch_id = x-user-branch-id`) |

## Why

`docs/INFORME_CPU.md` (§9.1, punto P0.3) deja un hueco concreto sin cerrar: todos los reportes exportables del sistema excepto dos ya protegen su PDF/XLSX con el guard uniforme `report-export-limits` (tope de filas por formato, `409 ReportTooLarge` antes de `renderToBuffer`/`buildWorkbook`) — `account-statement-ledger`, `payments/history`, `expenses/report`, `inventory/kardex`, `reports/purchases`, `reports/purchases/provider-payments` y `reports/sales-by-product` lo tienen. `cash-cut` y `sales-cut` no. Ambos renderizan el PDF/XLSX directamente sobre el detalle fila-por-fila (`rows` en cash-cut, `salesList` en sales-cut) sin ningún chequeo previo, pese a que ese detalle escala con el volumen de abonos o ventas del periodo filtrado y `renderToBuffer` es, por medición propia del informe, el mayor consumidor de CPU del sistema (700–880 ms por cada 1 000 filas). En una sucursal con alto tráfico o un rango de varios días, un `?format=pdf` sin techo puede acercarse al mismo costo de CPU que ya forzó el tope de 2 000 filas en el resto de reportes.

## What Changes

- `ReportsController.getCashCutReport`: antes del bloque `format === "pdf"`/`"xlsx"`, chequear `dto.rows.length > exportRowLimit(format)` y responder `reportTooLargeResponse(format, dto.rows.length)` si excede — mismo patrón ya usado en `getAccountStatementLedger` (líneas 405-406).
- `ReportsController.getSalesCutReport`: mismo chequeo sobre `dto.salesList.length`.
- Ningún cambio en `CashCutAssembler`, `SalesCutAssembler`, `CollectionsAssembler`, `PrismaCashCutRepository`, `PrismaSalesCutRepository` ni en el formato `json`.
- Ningún literal de tope nuevo: se reutiliza `exportRowLimit`/`reportTooLargeResponse`/`PDF_ROW_LIMIT`/`XLSX_ROW_LIMIT` de `src/shared/infrastructure/http/exportLimits.ts`, ya importados en el mismo archivo.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `report-export-limits`: el requirement "Respuesta 409 ReportTooLarge por formato" pasa a cubrir también `cash-cut` y `sales-cut` como endpoints protegidos por el mismo chequeo uniforme.
- `cash-cut-api`: nuevo requirement de tope de export (409 ReportTooLarge) para `?format=pdf`/`?format=xlsx`, sin tocar el requirement ya existente "Export formats for cash cut".
- `sales-cut-api`: nuevo requirement de tope de export para `salesList` en `?format=pdf`/`?format=xlsx`, sin tocar los desgloses (que mantienen "sin límite artificial de filas") ni el requirement ya existente "PDF export and format selection".

## Impact

- Código: `src/modules/reports/infrastructure/http/ReportsController.ts` (dos métodos), tests en `tests/unit/modules/reports/infrastructure/http/ReportsController.test.ts`.
- Sin migraciones, sin cambios de esquema, sin cambios de permisos ni de branch scoping.
- Entrega: PR contra `develop`, sin merge.
