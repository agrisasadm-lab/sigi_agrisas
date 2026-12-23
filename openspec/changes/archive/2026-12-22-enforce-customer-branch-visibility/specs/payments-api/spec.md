## ADDED Requirements

### Requirement: Membresía de cliente en deuda y abono a cuenta
`GET /api/v1/admin/customers/:id/payments` SHALL responder 404 (sin revelar existencia) cuando hay sucursal efectiva y el cliente no tiene membresía en ella. `POST /api/v1/admin/customers/:id/payments` SHALL responder 400 `{"error":"CustomerNotAvailableInBranch"}` cuando el cliente no tiene membresía en la sucursal de la operación, sin asignar folio, sin aplicar abonos y sin modificar saldos. El mensaje SHALL NO indicar en qué sucursal sí está el cliente. El orden de validación SHALL ser: body/params (400) → scoping de sucursal (401/403) → regla de membresía.

#### Scenario: Deuda de cliente ajeno
- **GIVEN** un operador de ZARIOZ sin bypass y un cliente sólo de PRADERA
- **WHEN** solicita `GET /customers/<id>/payments`
- **THEN** recibe 404

#### Scenario: Abono a cliente ajeno
- **GIVEN** un operador de ZARIOZ sin bypass y un cliente sólo de PRADERA
- **WHEN** envía `POST /customers/<id>/payments` con un monto válido
- **THEN** recibe 400 `CustomerNotAvailableInBranch`
- **AND** no se consume folio RB ni cambian `paid_amount` ni `current_balance`

#### Scenario: Admin abona en la sucursal del cliente
- **GIVEN** un usuario con `branches:access_all` y un cliente de PRADERA
- **WHEN** envía el abono con `branchId=<PRADERA>`
- **THEN** el abono se registra normalmente

#### Scenario: Admin abona en sucursal distinta a la del cliente
- **GIVEN** un usuario con `branches:access_all` y un cliente sólo de PRADERA
- **WHEN** envía el abono con `branchId=<ZARIOZ>`
- **THEN** recibe 400 `CustomerNotAvailableInBranch`
