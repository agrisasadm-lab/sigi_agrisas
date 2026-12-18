## ADDED Requirements

### Requirement: Tope de filas de export para el corte de caja
`GET /api/v1/admin/reports/cash-cut` con `?format=pdf` o `?format=xlsx` SHALL aplicar el tope de filas por formato de la capability `report-export-limits`, evaluado sobre `rows` (una fila por abono). Cuando `rows.length` exceda `exportRowLimit(format)`, el endpoint SHALL responder `409 {"error":"ReportTooLarge","limit":<tope del formato>,"format":"pdf"|"xlsx"}` (con `"suggestion":"xlsx"` en `format=pdf` cuando `rows.length` no exceda `XLSX_ROW_LIMIT`) sin invocar `renderToBuffer` ni `buildCashCutWorkbook`. El chequeo SHALL ejecutarse después de `requirePermission("reports:cash_cut_read")`, la validación de `from`/`to`/filtros y `resolveScopedBranchId`, y antes de generar el archivo. `?format=json` (o sin `format`) SHALL NOT verse afectado por este tope. `CashCutAssembler`, los totales y `byPaymentMethod` SHALL NOT cambiar de comportamiento.

#### Scenario: PDF dentro del tope exporta con éxito
- **WHEN** un usuario con `reports:cash_cut_read` pide `?format=pdf` y `rows.length` ≤ `PDF_ROW_LIMIT`
- **THEN** responde `200 application/pdf`

#### Scenario: PDF excede el tope y sugiere Excel
- **WHEN** un usuario con `reports:cash_cut_read` pide `?format=pdf` y `rows.length` > `PDF_ROW_LIMIT` pero ≤ `XLSX_ROW_LIMIT`
- **THEN** responde `409 {"error":"ReportTooLarge","limit":<PDF_ROW_LIMIT>,"format":"pdf","suggestion":"xlsx"}` sin invocar `renderToBuffer`

#### Scenario: XLSX excede su propio tope
- **WHEN** un usuario con `reports:cash_cut_read` pide `?format=xlsx` y `rows.length` > `XLSX_ROW_LIMIT`
- **THEN** responde `409 {"error":"ReportTooLarge","limit":10000,"format":"xlsx"}` sin `suggestion` y sin invocar `buildCashCutWorkbook`

#### Scenario: JSON sin límite
- **WHEN** un usuario con `reports:cash_cut_read` pide el corte de caja sin `format` o con `?format=json` y `rows.length` excede cualquiera de los topes de export
- **THEN** responde `200` con todas las filas, sin `409`

#### Scenario: Guards previos intactos
- **WHEN** un usuario sin `reports:cash_cut_read`, o fuera de su branch scope, pide un export que excedería el tope
- **THEN** recibe `401`/`403` y nunca `409 ReportTooLarge`
