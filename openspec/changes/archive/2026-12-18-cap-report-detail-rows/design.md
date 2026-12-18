## Context

Ver `proposal.md` → Why. Seis endpoints de reportes exportables ya aplican el guard uniforme `report-export-limits` (`src/shared/infrastructure/http/exportLimits.ts`: `exportRowLimit(format)` + `reportTooLargeResponse(format, length)`), con el chequeo ejecutándose después de `requirePermission` + validación + `resolveScopedBranchId` y antes de `renderToBuffer`/`buildWorkbook` — patrón ya visible en `ReportsController.getAccountStatementLedger` (líneas 405-406 del archivo actual). `getCashCutReport` y `getSalesCutReport` llaman al use case y renderizan PDF/XLSX directo, sin ese chequeo intermedio.

`CashCutAssembler.assemble(rawRows)` y `SalesCutAssembler.assemble(agg)` son servicios de dominio puros que ya reciben el dataset completo — no hay paginación ni `take` en `PrismaCashCutRepository.findRows` ni en el `salesListRows` de `PrismaSalesCutRepository.getAggregates` (confirmado en código). Los demás agregados de `SalesCutAggregates` (`byPaymentMethod`, `byDay`, `byCashier`, `byBranch`, `byDepartment`, `byProduct`) ya se calculan vía `$queryRaw GROUP BY` o `aggregate`/`groupBy` en SQL y su cardinalidad está acotada por la dimensión agrupada (días, cajeros, sucursales, departamentos, productos), no por el volumen de transacciones — no necesitan este guard.

## Goals / Non-Goals

**Goals:**
- Cerrar el único hueco de `report-export-limits` que quedaba abierto en los reportes exportables del sistema (historias 1 y 2 de la tabla).
- Reutilizar exactamente el mismo helper (`exportRowLimit`/`reportTooLargeResponse`) y el mismo punto de inserción (justo antes del bloque `if (format === "pdf")`) que ya usa `getAccountStatementLedger`, para que el guard sea mecánicamente idéntico al resto.

**Non-Goals:**
- No se toca ninguna agregación SQL existente, ni se mueve `byPaymentMethod`/`byDay`/etc. a un cálculo distinto — eso es P0.3 "agregación" en su sentido original y está fuera de este change (cash-cut ya tiene su agregación en JS justificada por el prorrateo de IVA fila-a-fila, documentado en `docs/INFORME_CPU.md` §9.1 y en `cash-cut-api`).
- No se pagina ni se limita el `?format=json` de ninguno de los dos endpoints — igual que el resto de reportes con este guard, el JSON sigue sin tope (coherente con el hallazgo del informe de que `JSON.stringify` de 10k filas cuesta ~1.5 ms, no es el problema de CPU).
- No se añade un endpoint, campo de respuesta ni parámetro de query nuevo.

## Decisions

**D1 — Chequear longitud post-fetch, no pre-count (Historia 1 y 2).** A diferencia de `purchases`/`provider-payments`/`sales-by-product`, que hacen un `COUNT` previo y pasan `exportRowLimit` al use case para evitar incluso la hidratación cuando se excede el tope, aquí se chequea `dto.rows.length`/`dto.salesList.length` **después** de que el use case ya corrió — mismo patrón que `getAccountStatementLedger`. Razón: en cash-cut/sales-cut el fetch completo ya es necesario para los totales/desgloses de `?format=json` (no hay paginación de por medio), así que un pre-count no ahorraría la hidratación — sólo evitaría la parte cara real: `renderToBuffer`/`buildWorkbook`, que es exactamente lo que este chequeo ya evita al colocarse antes de esas llamadas. Añadir pre-count aquí sería complejidad sin beneficio de CPU adicional.

**D2 — El tope aplica sólo al detalle, nunca a los desgloses agregados (Historia 2, Criterio de Aceptación "no afecta byProduct/byDay").** `sales-cut-api` ya especifica que los desgloses no tienen "límite artificial de filas" por diseño — su cardinalidad depende de dimensiones acotadas (días del rango, productos distintos vendidos), no de transacciones. Extender el chequeo a esos arrays sería un cambio de comportamiento no solicitado y potencialmente rompería reportes legítimos con muchos productos/días pero pocas transacciones por fila.

**D3 — Reutilizar `exportRowLimit`/`reportTooLargeResponse` sin ninguna variante nueva.** Ambos ya están importados en `ReportsController.ts` (usados por `getAccountStatementLedger`, `getPurchasesReport`, etc.). No se crea un tercer helper ni un literal de tope nuevo — el requirement "Sin literales de tope de export fuera del módulo compartido" de `report-export-limits` ya lo prohibiría.

## Risks / Trade-offs

- **[Riesgo] Un cliente que hoy exporta un cash-cut/sales-cut grande en PDF empieza a recibir 409.** → Mitigación: mismo comportamiento ya aceptado para los otros 6 reportes exportables desde `reduce-pdf-row-cap`/`fix-cpu-pending-issues`; el 409 incluye `suggestion: "xlsx"` cuando aplica, y XLSX soporta hasta 10 000 filas. No es una regresión nueva, es alcanzar paridad.
- **[Riesgo] El tope de cash-cut se evalúa sobre `rows` (abonos), no sobre ventas** → mismo criterio documentado ya en `cash-cut-api` para el resto del reporte (una fila = un abono); no introduce ambigüedad nueva.
- **[Trade-off] No se gana nada en `?format=json`** (sigue sin tope, sigue pagando el fetch completo) — aceptado porque el propio informe de CPU descarta el JSON como fuente de costo relevante.

## Criterios de Seguridad (trazabilidad obligatoria)

- Orden de guards preservado en ambos métodos: `requirePermission` → validación Zod (`from > to`, UUIDs) → `resolveScopedBranchId` → **(nuevo)** chequeo de tope → render. El chequeo nunca se mueve antes de `resolveScopedBranchId`, así que el tope siempre se evalúa sobre el dataset ya acotado por sucursal.
- El cuerpo del `409` (vía `reportTooLargeResponse`) no incluye filas, por construcción del helper compartido — no se abre ningún campo nuevo de la respuesta de error.
- `?format=json` no pasa por el chequeo nuevo, así que ningún usuario pierde acceso a datos que ya podía leer.
