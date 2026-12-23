## ADDED Requirements

### Requirement: Receptor de factura de venta pertenece a la sucursal de la venta
Al timbrar una factura a partir de una venta, si el body incluye un `customerId` receptor distinto, el sistema SHALL verificar que ese cliente tiene membresía en la sucursal de la venta; si no, SHALL responder 400 `{"error":"CustomerNotAvailableInBranch"}` antes de cualquier llamada al PAC (sin consumo de timbres) y sin persistir factura. Sin `customerId` en el body se usa el cliente de la venta y el comportamiento no cambia. El mensaje SHALL NO indicar en qué sucursal sí está el cliente.

#### Scenario: Receptor de otra sucursal
- **GIVEN** una venta completada de ZARIOZ y un cliente sólo de PRADERA
- **WHEN** se solicita timbrar la venta con `customerId=<cliente PRADERA>`
- **THEN** recibe 400 `CustomerNotAvailableInBranch`
- **AND** no se invoca al PAC ni se crea factura

#### Scenario: Sin receptor alterno
- **GIVEN** una venta completada de ZARIOZ
- **WHEN** se solicita timbrarla sin `customerId`
- **THEN** se factura al cliente de la venta como hasta ahora
