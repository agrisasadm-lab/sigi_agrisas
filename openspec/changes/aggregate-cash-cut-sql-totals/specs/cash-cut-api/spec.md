## MODIFIED Requirements

### Requirement: Dynamic payment method breakdown
El corte de caja SHALL incluir `byPaymentMethod`: una fila de totalizador por cada `payment_method` realmente usado en las filas del periodo (agrupado por `paymentMethodId`), con su nombre real del catálogo, `count` y `total`. El sistema SHALL NO hardcodear categorías fijas de forma de pago (el catálogo `payment_methods` es administrable por el usuario).

`byPaymentMethod.total`, `byPaymentMethod.count` y `totals.totalCollected` SHALL calcularse agregando en SQL (`SUM(customer_payments.amount)`/`COUNT(*)` agrupado por `payment_method_id`), no reduciendo en JS sobre `rows`. `totals.totalIva` SHALL seguir calculándose en JS a partir del prorrateo por fila (`CashCutAssembler`), porque requiere una división (`amount × sale.taxTotal / sale.total`) que no es segura de duplicar en un camino de agregación SQL separado sin riesgo de divergencia de redondeo frente al IVA ya mostrado por fila en `rows[].ivaAmount`.

#### Scenario: Desglose dinámico
- **WHEN** el periodo tiene abonos con 3 formas de pago distintas del catálogo
- **THEN** `byPaymentMethod` trae exactamente 3 filas, una por cada forma de pago usada, con su nombre real

#### Scenario: Forma de pago sin uso en el periodo
- **WHEN** un `payment_method` existe en el catálogo pero no tiene abonos en el periodo
- **THEN** no aparece en `byPaymentMethod`

#### Scenario: totalCollected agregado en SQL equivale a sumar las filas en JS
- **WHEN** el periodo tiene abonos de varias formas de pago con montos no triviales (decimales)
- **THEN** `totals.totalCollected` y cada `byPaymentMethod[].total` coinciden exactamente con la suma manual de `rows[].amount` agrupada por forma de pago, ordenado descendente por total

#### Scenario: totalIva no se mueve a SQL
- **WHEN** se calcula el corte de caja
- **THEN** `totals.totalIva` sigue derivándose de `CashCutAssembler.assemble(rows)` (prorrateo por fila), no de una agregación SQL separada
