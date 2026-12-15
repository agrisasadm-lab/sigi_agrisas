## ADDED Requirements

### Requirement: Caché de catálogo offline solo con productos asignados y activos de la sucursal
La sincronización del catálogo offline SHALL descargar únicamente productos asignados y activos (global y por sucursal) a la sucursal de trabajo, en ambos modos de scope. `GET /branches/:id/catalog-pricing` SHALL devolver únicamente precios y dosificaciones de productos asignados y activos (global y por sucursal) a esa sucursal, con el mismo criterio que el listado de productos por sucursal; el cliente conserva además en caché solo los de los productos descargados. Al re-sincronizar, productos inactivados o desasignados SHALL eliminarse de la caché local.

#### Scenario: Producto inactivado en la sucursal tras sync
- **WHEN** un producto se inactiva en la sucursal y se re-sincroniza
- **THEN** deja de aparecer en la búsqueda offline de esa sucursal

#### Scenario: Venta encolada de producto desactivado
- **WHEN** se sincroniza una venta offline con un producto inactivado entretanto
- **THEN** el backend responde 400 `ProductNotAvailableInBranch`, el ítem queda `failed` sin reintento automático y la cola muestra un mensaje accionable en español (el producto ya no está disponible en la sucursal; quitarlo y reintentar), no el texto crudo del servidor

#### Scenario: Otros rechazos de negocio conservan su mensaje
- **WHEN** el backend rechaza un ítem encolado con cualquier otro 4xx
- **THEN** la cola muestra el mensaje del servidor sin alterarlo (la detección de cotización vencida depende de él)

#### Scenario: catalog-pricing no expone productos fuera de la sucursal
- **WHEN** un producto está inactivo en la sucursal, no está asignado a ella o está inactivo globalmente
- **THEN** `GET /branches/:id/catalog-pricing` no incluye sus precios ni sus dosificaciones
