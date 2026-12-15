## ADDED Requirements

### Requirement: Gate de disponibilidad por sucursal (asignado y activo) en cotizaciones en ambos modos
Crear, actualizar y convertir una cotización SHALL rechazar con HTTP 400 `ProductNotAvailableInBranch` toda línea cuyo producto no tenga fila `branch_inventory` activa en la sucursal de la cotización, independientemente de `INVENTORY_SCOPE_MODE`. En conversión SHALL validarse antes de mover inventario o asignar folio; el mensaje no SHALL revelar otras sucursales.

#### Scenario: Crear cotización con producto inactivo en sucursal
- **WHEN** se crea una cotización con un producto inactivo en esa sucursal
- **THEN** responde 400 `ProductNotAvailableInBranch`

#### Scenario: Conversión con producto desactivado después
- **WHEN** se convierte una cotización autorizada cuyo producto fue inactivado en la sucursal tras cotizar
- **THEN** responde 400 `ProductNotAvailableInBranch` sin folio ni cambio de stock
