## ADDED Requirements

### Requirement: Gate de disponibilidad por sucursal (asignado y activo) en ambos modos
Crear una venta (`POST /sales`) o editar una venta completada SHALL rechazar con HTTP 400 `ProductNotAvailableInBranch` toda línea cuyo producto no tenga fila `branch_inventory` activa (`is_active=true`) en la sucursal de la venta, independientemente de `INVENTORY_SCOPE_MODE`. El check SHALL ejecutarse en la capa de aplicación tras validar producto activo y antes de resolver precios/dosificaciones; el mensaje no SHALL revelar otras sucursales ni estado en ellas.

#### Scenario: Producto inactivo en la sucursal
- **WHEN** se crea una venta en Huajuapan con un producto cuya fila de Huajuapan tiene `is_active=false`
- **THEN** responde 400 `ProductNotAvailableInBranch` sin mutar inventario ni folio

#### Scenario: Producto sin fila en la sucursal
- **WHEN** el producto no está asignado a la sucursal, en modo `general`
- **THEN** responde 400 `ProductNotAvailableInBranch`

#### Scenario: Edición de venta
- **WHEN** se edita una venta añadiendo un producto inactivo en su sucursal
- **THEN** responde 400 `ProductNotAvailableInBranch`
