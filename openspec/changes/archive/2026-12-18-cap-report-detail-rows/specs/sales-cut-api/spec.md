## ADDED Requirements

### Requirement: Tope de filas de export para el detalle del corte de ventas
`GET /api/v1/admin/reports/sales-cut` con `?format=pdf` o `?format=xlsx` SHALL aplicar el tope de filas por formato de la capability `report-export-limits`, evaluado exclusivamente sobre `salesList` (una fila por venta activa del periodo). Cuando `salesList.length` exceda `exportRowLimit(format)`, el endpoint SHALL responder `409 {"error":"ReportTooLarge","limit":<tope del formato>,"format":"pdf"|"xlsx"}` (con `"suggestion":"xlsx"` en `format=pdf` cuando `salesList.length` no exceda `XLSX_ROW_LIMIT`) sin invocar `renderToBuffer` ni `buildSalesCutWorkbook`. El chequeo SHALL ejecutarse después de `requirePermission("reports:sales_cut_read")`, la validación de periodo/filtros y `resolveScopedBranchId`, y antes de generar el archivo. Este tope SHALL NOT aplicarse a `byPaymentMethod`, `byCashier`, `byBranch`, `byDay`, `byDepartment` ni `byProduct`, que conservan su comportamiento sin límite artificial de filas ya especificado. `?format=json` (o sin `format`) SHALL NOT verse afectado. `SalesCutAssembler` y las agregaciones SQL del repositorio SHALL NOT cambiar de comportamiento.

#### Scenario: PDF dentro del tope exporta con éxito
- **WHEN** un usuario con `reports:sales_cut_read` pide `?format=pdf` y `salesList.length` ≤ `PDF_ROW_LIMIT`
- **THEN** responde `200 application/pdf`

#### Scenario: PDF excede el tope y sugiere Excel
- **WHEN** un usuario con `reports:sales_cut_read` pide `?format=pdf` y `salesList.length` > `PDF_ROW_LIMIT` pero ≤ `XLSX_ROW_LIMIT`
- **THEN** responde `409 {"error":"ReportTooLarge","limit":<PDF_ROW_LIMIT>,"format":"pdf","suggestion":"xlsx"}` sin invocar `renderToBuffer`

#### Scenario: XLSX excede su propio tope
- **WHEN** un usuario con `reports:sales_cut_read` pide `?format=xlsx` y `salesList.length` > `XLSX_ROW_LIMIT`
- **THEN** responde `409 {"error":"ReportTooLarge","limit":10000,"format":"xlsx"}` sin `suggestion` y sin invocar `buildSalesCutWorkbook`

#### Scenario: Los desgloses agregados no se ven afectados por el tope
- **WHEN** `salesList.length` excede el tope de export de `format=pdf` pero `byProduct` o `byDay` tienen pocas filas (agregadas en SQL)
- **THEN** el `409 ReportTooLarge` se evalúa únicamente contra `salesList`, no contra ningún desglose

#### Scenario: JSON sin límite
- **WHEN** un usuario con `reports:sales_cut_read` pide el corte de ventas sin `format` o con `?format=json` y `salesList.length` excede cualquiera de los topes de export
- **THEN** responde `200` con `salesList` completo, sin `409`

#### Scenario: Guards previos intactos
- **WHEN** un usuario sin `reports:sales_cut_read`, o fuera de su branch scope, pide un export que excedería el tope
- **THEN** recibe `401`/`403` y nunca `409 ReportTooLarge`
