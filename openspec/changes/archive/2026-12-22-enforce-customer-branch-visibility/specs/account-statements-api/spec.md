## ADDED Requirements

### Requirement: Membresía de cliente en estado de cuenta
El resumen de estado de cuenta (todos sus formatos: JSON, PDF, XLSX) SHALL incluir únicamente clientes con membresía en la sucursal efectiva resuelta por el scoping existente; `total` y paginación SHALL contar sólo esos clientes. El desglose por cliente y el recibo de anticipo SHALL responder 404 (mismo cuerpo que cliente inexistente, sin revelar su existencia) cuando hay sucursal efectiva y el cliente no tiene membresía en ella. Sin sucursal efectiva (bypass sin `branchId`) SHALL incluir todos los clientes. Este requirement complementa "Branch scoping for account statements", que sigue limitando los movimientos.

#### Scenario: Resumen de usuario no-bypass
- **GIVEN** un operador de ZARIOZ sin `branches:access_all`
- **WHEN** solicita `GET /api/v1/admin/reports/account-statements` en cualquier formato
- **THEN** `total` y las filas incluyen sólo clientes con membresía en ZARIOZ

#### Scenario: Desglose de cliente ajeno
- **GIVEN** un operador de ZARIOZ sin bypass y un cliente con membresía sólo en PRADERA
- **WHEN** solicita `GET /api/v1/admin/reports/account-statements/<id>`
- **THEN** recibe 404 sin datos del cliente

#### Scenario: Admin filtra por sucursal
- **GIVEN** un usuario con `branches:access_all`
- **WHEN** solicita el resumen con `?branchId=<PRADERA>`
- **THEN** sólo aparecen clientes con membresía en PRADERA

#### Scenario: Admin sin filtro
- **GIVEN** un usuario con `branches:access_all`
- **WHEN** solicita el resumen sin `branchId`
- **THEN** aparecen todos los clientes

#### Scenario: Cliente con varias sucursales
- **GIVEN** un cliente con membresía en ZARIOZ y PRADERA
- **WHEN** operadores de ZARIOZ y de PRADERA consultan el resumen
- **THEN** el cliente aparece para ambos

#### Scenario: Sucursal ajena explícita
- **GIVEN** un operador de ZARIOZ sin bypass
- **WHEN** envía `?branchId=<PRADERA>`
- **THEN** recibe 403 (comportamiento existente del scoping se conserva)
