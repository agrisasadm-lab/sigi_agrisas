# Proposal: aggregate-cash-cut-sql-totals

## Why

`docs/INFORME_CPU.md` (§9.1, P0.3 "Agregación en SQL") marcaba el corte de caja como parcial: `byPaymentMethod` y `totals.totalCollected` se calculaban reduciendo en JS sobre todas las filas de `rows` (`CashCutAssembler`), en vez de agregarse en SQL como ya hacía `sales-cut` (`PrismaSalesCutRepository.getAggregates`, `groupBy`/`$queryRaw`). El change `cap-report-detail-rows` cerró el riesgo de `renderToBuffer` sin tope (409 `ReportTooLarge`), pero declaró explícitamente como Non-Goal tocar la agregación — dejando abierta la parte literal de P0.3 para cash-cut.

Al revisar qué parte de esa agregación se puede mover a SQL sin riesgo: `byPaymentMethod.total` y `totals.totalCollected` son `SUM(customer_payments.amount)`/`COUNT(*)` puros, sin ninguna división ni prorrateo — moverlos a SQL es seguro y equivalente byte-a-byte. `totals.totalIva` en cambio requiere el prorrateo por fila (`amount × sale.taxTotal / sale.total`, calculado en `CashCutAssembler` porque `customer_payments` no persiste IVA propio) — moverlo introduciría una fuente de verdad paralela con riesgo real de divergencia de redondeo frente al IVA ya mostrado por fila. Por eso `totalIva` se queda en JS, deliberadamente, igual que ya estaba documentado en `cash-cut-api`.

## What Changes

- `CashCutRepository.findPaymentMethodAggregates(filters)`: nuevo método que agrupa `customer_payments` por `paymentMethodId` en SQL (`groupBy` de Prisma — mismo patrón que `PrismaSalesCutRepository.getAggregates`), devolviendo `count`/`total` por forma de pago.
- `GetCashCutReportUseCase`: `byPaymentMethod` y `totals.totalCollected` ahora vienen de `findPaymentMethodAggregates` en vez de reducirse sobre `CashCutAssembler.assemble(rawRows)`. `rows` y `totals.totalIva` NO cambian — siguen viniendo de `CashCutAssembler` (prorrateo por fila, sin tocar).
- `PrismaCashCutRepository`/`InMemoryCashCutRepository`: implementan el nuevo método del puerto; el WHERE de filtros se factoriza para que `findRows` y `findPaymentMethodAggregates` compartan una sola fuente de verdad.
- Tests de equivalencia: el total agregado en SQL debe coincidir con la suma manual de los montos por fila (mismos datos, dos caminos).

## Capabilities

**Modified:**
- `cash-cut-api`: el requirement "Dynamic payment method breakdown" se extiende para declarar que `byPaymentMethod`/`totalCollected` se calculan agregando en SQL, no reduciendo en JS sobre `rows`.

**New:** ninguna.

## Historia de Usuario

| # | Rol | Tarea | Motivo | Criterios de Aceptación | Criterios de Seguridad |
|---|---|---|---|---|---|
| 1 | Desarrollador de reportes / Mantenedor de la plataforma | Como desarrollador de reportes, quiero que `byPaymentMethod` y `totals.totalCollected` del corte de caja se calculen con `SUM`/`COUNT` agregados en SQL en vez de reducir en JS sobre todas las filas del periodo, para cerrar la brecha de agregación SQL del informe de CPU sin arriesgar el cálculo de IVA prorrateado que sí debe quedarse en JS | - `byPaymentMethod` y `totalCollected` deben ser idénticos (mismos valores, mismo orden desc por total) a los que producía `CashCutAssembler` antes del cambio, verificado con test de equivalencia sobre múltiples formas de pago<br>- `totals.totalIva` y `rows` no cambian de ningún modo (mismo cálculo, mismas pruebas existentes en verde)<br>- Periodo sin abonos sigue devolviendo `byPaymentMethod: []`, `totalCollected: "0.0000"`<br>- `findPaymentMethodAggregates` y `findRows` comparten el mismo filtro (branchId/customerId/paymentMethodId/rango de fechas) desde una sola función, sin duplicar lógica de WHERE | - El nuevo método del repositorio respeta branch scoping: una llamada con `branchId` acotado no agrega abonos de otras sucursales<br>- Ningún cálculo de dinero cambia de resultado — sólo cambia dónde se ejecuta la suma (SQL vs JS), nunca la fórmula ni el redondeo mostrado al usuario<br>- Sin cambios de superficie HTTP: mismo shape de respuesta, mismos permisos (`reports:cash_cut_read`), mismo guard order |

## Impact

- Código: `src/modules/reports/application/ports/CashCutRepository.ts`, `.../application/use-cases/GetCashCutReportUseCase.ts`, `.../domain/value-objects/CashCutFilters.ts`, `.../infrastructure/repositories/PrismaCashCutRepository.ts`, `.../infrastructure/repositories/InMemoryCashCutRepository.ts`.
- Specs: `cash-cut-api` (modificado).
- Sin migraciones, sin cambios de API pública HTTP, sin cambios de permisos.
