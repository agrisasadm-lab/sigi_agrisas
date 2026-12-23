## ADDED Requirements

### Requirement: Buscador de clientes siempre acotado a la sucursal de la operación
Todo buscador de clientes de la UI SHALL recibir explícitamente la sucursal de la operación y enviarla como `branchId` en la búsqueda; omitirla SHALL ser un error de compilación. Un valor nulo explícito SHALL usarse sólo cuando un usuario con bypass no ha elegido sucursal, y entonces el buscador muestra todos los clientes. Aplica a POS, Cotizaciones, Facturación (timbrar venta y factura parcial) y Abono global.

#### Scenario: Timbrar venta
- **GIVEN** la pantalla de timbrado de una venta de ZARIOZ
- **WHEN** el usuario busca cliente receptor
- **THEN** sólo aparecen clientes con membresía en ZARIOZ

#### Scenario: Factura parcial con sucursal elegida
- **GIVEN** el formulario de factura parcial con la sucursal PRADERA elegida
- **WHEN** el usuario busca cliente
- **THEN** sólo aparecen clientes con membresía en PRADERA

#### Scenario: Abono global sin sucursal elegida (bypass)
- **GIVEN** un usuario con `branches:access_all` sin sucursal elegida en abono global
- **WHEN** busca cliente
- **THEN** aparecen todos los clientes

#### Scenario: Buscador sin sucursal declarada
- **GIVEN** un componente nuevo que usa el buscador de clientes sin pasar la sucursal
- **WHEN** se ejecuta `npm run build`
- **THEN** la compilación de tipos falla
