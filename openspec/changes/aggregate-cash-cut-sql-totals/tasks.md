# Tasks: aggregate-cash-cut-sql-totals

## 1. Domain / Port

- [x] 1.1 `CashCutFilters.ts`: agregar `CashCutPaymentMethodAggregateRow`
- [x] 1.2 `CashCutRepository` (puerto): agregar `findPaymentMethodAggregates(filters)`

## 2. Infraestructura

- [x] 2.1 `PrismaCashCutRepository`: factorizar WHERE compartido (`where(filters)`), implementar `findPaymentMethodAggregates` vía `groupBy` + resolución de nombres (mismo patrón que `PrismaSalesCutRepository.getAggregates`)
- [x] 2.2 `InMemoryCashCutRepository`: factorizar `matches(filters)`, implementar `findPaymentMethodAggregates` equivalente en JS (para tests)

## 3. Application

- [x] 3.1 `GetCashCutReportUseCase`: `byPaymentMethod`/`totals.totalCollected` desde `findPaymentMethodAggregates` (en paralelo con `findRows`); `rows`/`totals.totalIva` sin cambios desde `CashCutAssembler`

## 4. Tests

- [x] 4.1 `PrismaCashCutRepository.test.ts`: cobertura de `findPaymentMethodAggregates` (WHERE compartido, resolución code/label, sum/count por grupo, periodo vacío sin consultar payment_methods)
- [x] 4.2 `GetCashCutReportUseCase.test.ts`: test de equivalencia explícito — múltiples formas de pago, `totalCollected` agregado en SQL coincide con la suma manual, orden desc por total
- [x] 4.3 Suite completa de `tests/unit/modules/reports` en verde (280/280), sin tocar fixtures de tests preexistentes (prueba implícita de no-regresión)

## 5. Specs y documentación

- [x] 5.1 `cash-cut-api`: requirement "Dynamic payment method breakdown" extendido (MODIFIED) con 2 escenarios nuevos
- [x] 5.2 `opsx:sync` aplicado a spec principal

## 6. Verificación y entrega

- [x] 6.1 Node 24: `npm test` (614/616 suites, 4685/4699 tests, 2 suites/14 tests skipped sin relación), `npx tsc --noEmit` limpio, `npm run lint` sin errores nuevos, `npm run build` OK
- [x] 6.2 `opsx:verify`: sin hallazgos CRITICAL/WARNING. 1 requirement modificado (`Dynamic payment method breakdown`), 4 escenarios (2 preexistentes intactos + 2 nuevos), todos cubiertos por tests. Diseño D1-D4 respetado (SUM/COUNT en SQL sin tocar prorrateo de IVA, patrón `groupBy` idéntico a sales-cut, WHERE compartido, llamada en paralelo)
- [x] 6.3 Commit + push + actualizar PR existente (#127, mismo branch — continuación de `cap-report-detail-rows`, cierra P0.3 completo)
