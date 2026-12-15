## ADDED Requirements

### Requirement: Caché de catálogo offline solo con productos asignados y activos de la sucursal
La sincronización del catálogo offline SHALL descargar únicamente productos asignados y activos (global y por sucursal) a la sucursal de trabajo, en ambos modos de scope. `GET /branches/:id/catalog-pricing` devuelve precios de la sucursal y dosificaciones del catálogo sin filtrar por asignación; el cliente SHALL conservar en caché solo los precios/dosificaciones de los productos descargados (asignados y activos). Al re-sincronizar, productos inactivados o desasignados SHALL eliminarse de la caché local.

#### Scenario: Producto inactivado en la sucursal tras sync
- **WHEN** un producto se inactiva en la sucursal y se re-sincroniza
- **THEN** deja de aparecer en la búsqueda offline de esa sucursal

#### Scenario: Venta encolada de producto desactivado
- **WHEN** se sincroniza una venta offline con un producto inactivado entretanto
- **THEN** el backend responde 400 `ProductNotAvailableInBranch` y la UI muestra un error claro en la cola
