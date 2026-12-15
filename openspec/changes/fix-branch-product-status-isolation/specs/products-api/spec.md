## ADDED Requirements

### Requirement: Listado de productos por sucursal filtra por asignación activa en ambos modos
Cuando `GET /api/v1/admin/products` recibe `branchId` válido (tras `resolveScopedBranchId`), SHALL devolver únicamente productos con fila en `branch_inventory` para esa sucursal y, salvo `includeInactive=true`, con `branch_inventory.is_active=true` y `products.is_active=true` (con `includeInactive=true` se incluyen también los productos inactivos globalmente y las filas inactivas de la sucursal, para vistas de gestión; la asignación sigue siendo obligatoria), sin depender de `INVENTORY_SCOPE_MODE`. `stock` SHALL corresponder a esa sucursal. Sin `branchId`, el listado SHALL permanecer global y sin cambios.

#### Scenario: Producto no asignado no aparece
- **WHEN** se consulta `?branchId=<Huajuapan>` y el producto solo está asignado a Sarios, en modo `general` o `branch`
- **THEN** no aparece en `items` ni en `total`

#### Scenario: Producto inactivo en la sucursal no aparece
- **WHEN** la fila de Huajuapan tiene `is_active=false`
- **THEN** no aparece en el listado de Huajuapan y sí en el de Sarios si allí está activo

#### Scenario: Sin sucursal el listado es global
- **WHEN** un admin consulta sin `branchId`
- **THEN** el comportamiento no cambia

#### Scenario: Sucursal ajena rechazada
- **WHEN** un usuario sin `branches:access_all` envía otro `branchId`
- **THEN** responde 403; un `branchId` no UUID responde 400 antes del scope

### Requirement: Auto-asignación de productos nuevos en ambos modos
Al crear un producto, el sistema SHALL intentar crear `branch_inventory` (`quantity=0`, `is_active=true`) para toda sucursal con `isActive=true` en ambos modos, con la misma semántica best-effort existente.

#### Scenario: Producto nuevo visible en todas las sucursales activas
- **WHEN** se crea un producto en modo `general`
- **THEN** se asigna a todas las sucursales activas y aparece en sus catálogos
