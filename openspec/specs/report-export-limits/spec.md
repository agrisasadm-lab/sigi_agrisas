# Spec: report-export-limits

## Purpose

Topes de filas de export por formato (PDF/XLSX) y respuesta 409 ReportTooLarge uniforme para los reportes exportables.

---
## Requirements

### Requirement: Topes de filas de export por formato
El sistema SHALL definir en un único módulo (`src/shared/infrastructure/http/exportLimits.ts`) dos topes de filas para exports de reportes: `PDF_ROW_LIMIT` y `XLSX_ROW_LIMIT`. `XLSX_ROW_LIMIT` SHALL ser `10000` y no ser configurable. `PDF_ROW_LIMIT` SHALL tomar su valor de la variable de entorno `REPORT_PDF_ROW_LIMIT` (entero) acotado al rango `[100, XLSX_ROW_LIMIT]`; un valor ausente, vacío, no numérico o fuera de rango SHALL resolverse al default `2000`. Todo endpoint de reporte con `?format=pdf` o `?format=xlsx` SHALL obtener su tope exclusivamente de este módulo mediante `exportRowLimit(format)`; ningún controller, use case ni servicio SHALL declarar un literal propio de tope de export. El tope SHALL NOT poder modificarse mediante query string, body ni headers de la request.

#### Scenario: Default de PDF sin variable de entorno
- **WHEN** `REPORT_PDF_ROW_LIMIT` no está definida
- **THEN** `PDF_ROW_LIMIT` es `2000` y `XLSX_ROW_LIMIT` es `10000`

#### Scenario: Variable de entorno válida
- **WHEN** `REPORT_PDF_ROW_LIMIT=1000`
- **THEN** `PDF_ROW_LIMIT` es `1000`

#### Scenario: Variable de entorno inválida o fuera de rango
- **WHEN** `REPORT_PDF_ROW_LIMIT` vale `abc`, vacío, `50` o `99999`
- **THEN** `PDF_ROW_LIMIT` se resuelve al default `2000` (o se acota a `[100, 10000]` según el valor) y nunca excede `XLSX_ROW_LIMIT`

#### Scenario: Tope no manipulable desde la request
- **WHEN** un cliente envía `?limit=100000` o `?pdfRowLimit=100000` en un export
- **THEN** el parámetro se ignora y el tope aplicado sigue siendo el del módulo compartido

### Requirement: Respuesta 409 ReportTooLarge por formato
Cuando el dataset de un export excede el tope de su formato, el endpoint SHALL responder `409` con el cuerpo `{"error":"ReportTooLarge","limit":<tope del formato>,"format":"pdf"|"xlsx"}`. Para `format=pdf`, el cuerpo SHALL incluir además `"suggestion":"xlsx"` si y sólo si el dataset no excede `XLSX_ROW_LIMIT`. Para `format=xlsx` el cuerpo SHALL NOT incluir `suggestion`. El cuerpo SHALL NOT contener filas del dataset, el conteo exacto de filas ni rutas internas. El chequeo SHALL ejecutarse después de `requirePermission`, validación de entrada y branch scoping, y antes de `renderToBuffer` o de construir el workbook. Un dataset de exactamente el tope SHALL exportarse con `200`; con tope + 1 SHALL responder `409`. Este guard uniforme SHALL cubrir, además de los reportes ya protegidos, los endpoints `GET /api/v1/admin/reports/cash-cut` (evaluado sobre `rows`) y `GET /api/v1/admin/reports/sales-cut` (evaluado sobre `salesList`).

#### Scenario: PDF excede el tope PDF pero cabe en XLSX
- **WHEN** el dataset tiene `PDF_ROW_LIMIT + 1` filas y `format=pdf`
- **THEN** responde `409 {"error":"ReportTooLarge","limit":<PDF_ROW_LIMIT>,"format":"pdf","suggestion":"xlsx"}` sin invocar `renderToBuffer`

#### Scenario: Borde exacto del tope PDF
- **WHEN** el dataset tiene exactamente `PDF_ROW_LIMIT` filas y `format=pdf`
- **THEN** responde `200 application/pdf`

#### Scenario: XLSX no se ve afectado por el tope PDF
- **WHEN** el dataset tiene entre `PDF_ROW_LIMIT + 1` y `10000` filas y `format=xlsx`
- **THEN** responde `200` con el archivo xlsx adjunto

#### Scenario: XLSX excede su propio tope
- **WHEN** el dataset tiene más de `10000` filas y `format=xlsx`
- **THEN** responde `409 {"error":"ReportTooLarge","limit":10000,"format":"xlsx"}` sin `suggestion`

#### Scenario: PDF excede incluso el tope XLSX
- **WHEN** el dataset tiene más de `10000` filas y `format=pdf`
- **THEN** responde `409 {"error":"ReportTooLarge","limit":<PDF_ROW_LIMIT>,"format":"pdf"}` sin `suggestion`

#### Scenario: JSON no cambia
- **WHEN** se solicita `format=json` (o sin `format`) con paginación
- **THEN** el comportamiento es el existente y el tope PDF no aplica

#### Scenario: Guards previos al chequeo de tope
- **WHEN** un usuario sin el permiso del reporte, o fuera del branch scope, pide un export que excedería el tope
- **THEN** recibe `401`/`403` y nunca el `409 ReportTooLarge`

#### Scenario: Corte de caja cubierto por el guard uniforme
- **WHEN** `GET /api/v1/admin/reports/cash-cut?format=pdf` tiene más filas en `rows` que `PDF_ROW_LIMIT`
- **THEN** responde `409 ReportTooLarge` sin invocar `renderToBuffer`, igual que el resto de reportes protegidos por esta capability

#### Scenario: Corte de ventas cubierto por el guard uniforme
- **WHEN** `GET /api/v1/admin/reports/sales-cut?format=xlsx` tiene más filas en `salesList` que `XLSX_ROW_LIMIT`
- **THEN** responde `409 ReportTooLarge` sin invocar `buildSalesCutWorkbook`, igual que el resto de reportes protegidos por esta capability

### Requirement: Sin literales de tope de export fuera del módulo compartido
Un test guardián SHALL fallar si algún controller o use case de export contiene un literal numérico `10000`/`10_000` usado como tope de filas fuera de `exportLimits.ts`, de modo que un endpoint nuevo no pueda reintroducir un tope divergente.

#### Scenario: Literal de tope introducido en un controller
- **WHEN** un controller de reportes declara `const X = 10_000` como límite de export
- **THEN** el test guardián falla indicando archivo y línea
