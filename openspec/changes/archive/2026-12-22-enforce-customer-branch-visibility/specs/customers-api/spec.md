## ADDED Requirements

### Requirement: Visibilidad de cliente por sucursal transversal a todos los módulos
Toda lectura o escritura sobre un cliente en cualquier módulo del sistema (catálogo, POS, cotizaciones, estado de cuenta, abonos, facturación y futuros) SHALL aplicar la membresía `customer_branches` respecto de la sucursal efectiva de la operación: un cliente SHALL considerarse visible para una sucursal sólo si tiene membresía en ella. Un usuario sin `branches:access_all` SHALL quedar limitado a su propia sucursal; un usuario con bypass sin sucursal elegida SHALL ver todos los clientes. La regla SHALL implementarse en un único punto compartido y SHALL existir una verificación automatizada en la suite de tests que falle cuando código del backend consulte clientes de forma masiva sin pasar por ese punto, salvo excepciones declaradas en una lista que sólo puede reducirse y donde cada entrada lleva su justificación. Este requirement no cambia el schema ni los datos.

#### Scenario: Consulta nueva de clientes sin la regla de sucursal
- **GIVEN** un archivo del backend que consulta clientes en lote (listar/contar/buscar el primero, o un `JOIN customers` en SQL crudo) sin usar el punto compartido de visibilidad
- **AND** ese archivo no está en la lista de excepciones
- **WHEN** se ejecuta `npm test`
- **THEN** la verificación automatizada falla indicando ruta y línea de la consulta

#### Scenario: Lista de excepciones con justificación
- **GIVEN** la lista de excepciones de la verificación automatizada
- **WHEN** se revisa su contenido
- **THEN** cada entrada incluye la justificación de por qué no requiere el filtro de sucursal (p. ej. el join cuelga de ventas ya limitadas por sucursal)

#### Scenario: Catálogo de clientes usa la misma regla
- **WHEN** un usuario sin bypass lista `GET /api/v1/admin/customers`
- **THEN** el resultado es idéntico al obtenido antes de este cambio (sólo clientes con membresía en su sucursal), ahora resuelto por el punto compartido
