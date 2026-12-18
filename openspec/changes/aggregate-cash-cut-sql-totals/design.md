# Design: aggregate-cash-cut-sql-totals

## Context

`docs/INFORME_CPU.md` §9.1 marca P0.3 "Agregación en SQL" como parcial para cash-cut, con la nota explícita: "cash-cut necesita fila por abono para prorratear IVA" — es decir, el propio informe ya reconocía que no toda la agregación se puede mover sin romper el prorrateo. `cap-report-detail-rows` (change previo, ya en PR) cerró el riesgo de `renderToBuffer` sin tope, pero su `design.md` declaró explícitamente como Non-Goal tocar `CashCutAssembler` o la agregación. Este change cierra la parte de P0.3 que SÍ se puede mover sin riesgo.

## Goals / Non-Goals

**Goals:**
- Mover a SQL la parte de la agregación del corte de caja que es matemáticamente segura: `SUM(amount)`/`COUNT(*)` por forma de pago.
- Mantener `rows` y `totals.totalIva` exactamente como están (mismo código, mismas pruebas).
- Una sola fuente de verdad para el filtro WHERE entre `findRows` y el nuevo `findPaymentMethodAggregates`.

**Non-Goals:**
- NO mover `totals.totalIva` a SQL. Requiere `amount × sale.taxTotal / sale.total` por fila — una división, no una suma — y ya se muestra per-fila en `rows[].ivaAmount`. Agregarlo en SQL abriría dos caminos de redondeo para el mismo número (banker's rounding en `CashCutAssembler` vs. el redondeo por defecto de Postgres NUMERIC en una división), con riesgo real de que `totals.totalIva` no cuadre exactamente con `SUM(rows[].ivaAmount)` en casos extremos.
- NO tocar `CollectionsAssembler`/`GetCollectionsReportUseCase` (mismo repo, pero agrupa por cliente/ticket, no por forma de pago — fuera de alcance).
- NO tocar `rows` ni la paginación/tope de `cap-report-detail-rows`.

## Decisions

**D1 — Qué se agrega en SQL y qué no.** `byPaymentMethod.total`/`totals.totalCollected` = suma de `customer_payments.amount` sin ninguna operación aritmética adicional (no hay división, no hay prorrateo). Postgres `SUM` sobre `NUMERIC(14,4)` es exacto —sin error de punto flotante— así que el resultado es idéntico al de sumar los mismos valores ya redondeados a 4 decimales en JS. `totals.totalIva` sigue viniendo de `CashCutAssembler.assemble(rawRows)`, sin cambios.

**D2 — Mismo patrón que `sales-cut`.** `PrismaSalesCutRepository.getAggregates` ya usa `prisma.sale.groupBy({ by: ["paymentMethodId"], ... })` + una segunda consulta para resolver nombres. `PrismaCashCutRepository.findPaymentMethodAggregates` replica el mismo patrón sobre `customer_payments`/`payment_methods`, en vez de usar `$queryRaw` — más seguro de tipos, sin SQL crudo para un caso que `groupBy` ya cubre.

**D3 — Filtro WHERE compartido.** `PrismaCashCutRepository` extrae el WHERE de `findRows` a un método privado `where(filters)` reutilizado por ambos métodos del repositorio, para que no puedan divergir con el tiempo (ej. alguien agrega un filtro nuevo a uno y se olvida del otro).

**D4 — `GetCashCutReportUseCase` llama ambos métodos en paralelo** (`Promise.all([findRows, findPaymentMethodAggregates])`) — mismo costo de una query adicional pequeña (GROUP BY sobre pocas filas), ejecutada junto al `findMany` existente, no en serie.

## Riesgos y Trade-offs

- **Riesgo de divergencia SQL vs JS para `totalCollected`**: mitigado — ambos suman el mismo campo `amount` sin transformación, y se agrega un test de equivalencia explícito (`GetCashCutReportUseCase.test.ts`) con múltiples formas de pago y montos no triviales.
- **Dos queries en vez de una**: costo marginal — el GROUP BY es sobre las mismas filas que ya se traen con `findRows`, pero agregadas en el motor de BD en vez de en Node; para los volúmenes reales de un corte de caja (un día/sucursal) esto no es la optimización que mueve la aguja de CPU — es la que cierra la brecha arquitectónica del informe sin asumir el riesgo de mover el prorrateo de IVA.

## Criterios de Seguridad (trazabilidad)

- Branch scoping: `findPaymentMethodAggregates` recibe el mismo `CashCutFilters` (incluye `branchId` ya resuelto por `resolveScopedBranchId` en el controller, sin cambios) — no hay bypass nuevo.
- Ningún cambio de permisos, guard order, ni shape de respuesta HTTP.
- Ningún cálculo de dinero cambia de fórmula ni de redondeo — sólo el motor que ejecuta la suma.
