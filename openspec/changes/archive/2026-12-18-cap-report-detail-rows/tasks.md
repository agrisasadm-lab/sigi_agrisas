## 1. Tests primero — corte de caja (Historia 1)

- [x] 1.1 `tests/unit/modules/reports/infrastructure/http/ReportsController.test.ts`: `getCashCutReport` con `?format=pdf` y `rows.length` = `PDF_ROW_LIMIT` responde `200` (borde exacto, sin romper el caso existente)
- [x] 1.2 Mismo archivo: `?format=pdf` y `rows.length` = `PDF_ROW_LIMIT + 1` responde `409 {"error":"ReportTooLarge","limit":<PDF_ROW_LIMIT>,"format":"pdf","suggestion":"xlsx"}` y no invoca `renderToBuffer` (spy/mock del import dinámico)
- [x] 1.3 Mismo archivo: `?format=xlsx` y `rows.length` > `XLSX_ROW_LIMIT` responde `409` sin `suggestion` y no invoca `buildCashCutWorkbook`
- [x] 1.4 Mismo archivo: `?format=json` (y sin `format`) con `rows.length` > ambos topes sigue respondiendo `200` con todas las filas
- [x] 1.5 Mismo archivo: usuario sin `reports:cash_cut_read` sigue recibiendo `403` sin llegar al chequeo de tope (guard order)

## 2. Tests primero — corte de ventas (Historia 2)

- [x] 2.1 Mismo archivo: `getSalesCutReport` con `?format=pdf` y `salesList.length` = `PDF_ROW_LIMIT` responde `200`
- [x] 2.2 Mismo archivo: `?format=pdf` y `salesList.length` = `PDF_ROW_LIMIT + 1` responde `409` con `suggestion: "xlsx"` y no invoca `renderToBuffer`
- [x] 2.3 Mismo archivo: `?format=xlsx` y `salesList.length` > `XLSX_ROW_LIMIT` responde `409` sin `suggestion` y no invoca `buildSalesCutWorkbook`
- [x] 2.4 Mismo archivo: `salesList.length` excede el tope pero `byProduct`/`byDay` tienen pocas filas → el `409` se evalúa igual (el tope ignora los desgloses)
- [x] 2.5 Mismo archivo: `?format=json` con `salesList.length` por encima de ambos topes sigue respondiendo `200` completo
- [x] 2.6 Mismo archivo: usuario sin `reports:sales_cut_read` sigue recibiendo `403` sin llegar al chequeo de tope

## 3. Implementación

- [x] 3.1 `ReportsController.getCashCutReport`: insertar `if ((format === "pdf" || format === "xlsx") && dto.rows.length > exportRowLimit(format)) return reportTooLargeResponse(format, dto.rows.length);` inmediatamente después de obtener `dto` y antes del bloque `if (format === "pdf")`
- [x] 3.2 `ReportsController.getSalesCutReport`: mismo chequeo sobre `dto.salesList.length`, en el mismo punto relativo
- [x] 3.3 Confirmar que no se declaran literales de tope nuevos (reutilizar `exportRowLimit`/`reportTooLargeResponse` ya importados en el archivo)

## 4. Specs y documentación

- [x] 4.1 Sincronizar `openspec/specs/report-export-limits/spec.md`, `openspec/specs/cash-cut-api/spec.md` y `openspec/specs/sales-cut-api/spec.md` con las deltas de este change (vía `opsx:sync` o archive)
- [x] 4.2 N/A: `docs/INFORME_CPU.md` ya no está versionado (removido en `b0da6dd5`); sólo existe local, sin trackear, fuera de este worktree — no se edita desde una sesión aislada

## 5. Verificación y entrega

- [x] 5.1 Node 24 (`source ~/.nvm/nvm.sh && nvm use`): `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` en verde
- [x] 5.2 `opsx:verify`: sin hallazgos CRITICAL/WARNING. 3 requirements (1 modificado, 2 nuevos), 11 escenarios de spec, todos cubiertos por los 10 tests nuevos + el código aplicado. Diseño (D1 post-fetch check, D2 tope sólo sobre detalle, D3 sin literal nuevo) respetado. Orden de guards verificado contra el código real
- [x] 5.3 Push y `gh pr create --base develop` (sin merge) — https://github.com/impulzo/sigi_agrisas/pull/127
