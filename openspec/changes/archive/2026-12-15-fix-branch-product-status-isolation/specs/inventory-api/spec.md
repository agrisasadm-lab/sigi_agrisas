## ADDED Requirements

### Requirement: Estado activo por sucursal en el inventario
El sistema SHALL almacenar en cada fila de `branch_inventory` un estado `isActive` (boolean, default `true`) independiente de `products.is_active`. `PATCH /api/v1/admin/branches/:id/inventory/:productId` (permiso `inventory:write`) SHALL aceptar `isActive` y modificar únicamente esa fila `(branchId, productId)`; no SHALL alterar `quantity`, `reservedQuantity`, `reorderPoint` ni filas de otras sucursales. El estado efectivo de un producto en una sucursal SHALL ser `products.is_active AND branch_inventory.is_active`. Reactivar `products.is_active` NO SHALL modificar `branch_inventory.is_active`. El DTO de inventario SHALL incluir `isActive`.

#### Scenario: Inactivar en una sucursal no afecta a otra
- **WHEN** un producto está asignado a Huajuapan y Sarios y se envía `PATCH` con `{"isActive": false}` para Huajuapan
- **THEN** responde 200 con `isActive:false` y la fila de Sarios conserva `isActive:true`

#### Scenario: Reactivar conserva existencias
- **WHEN** se reactiva (`isActive:true`) una fila previamente inactiva
- **THEN** `quantity`, `reorderPoint` y el historial de movimientos permanecen sin cambio

#### Scenario: Inactivar global no se revierte por sucursal
- **WHEN** `products.is_active` pasa a `false` y luego a `true`
- **THEN** las filas con `branch_inventory.is_active=false` siguen inactivas

#### Scenario: Orden de validación del PATCH
- **WHEN** el `:id` no es UUID o el body es inválido
- **THEN** responde 400 antes de evaluar branch scoping; un operador sin `branches:access_all` sobre otra sucursal recibe 403

#### Scenario: Operador sin permiso de escritura
- **WHEN** un usuario sin `inventory:write` envía el PATCH
- **THEN** responde 403 y no hay cambios

### Requirement: Listado de inventario aislado por sucursal con filtro de estado
`GET /api/v1/admin/branches/:id/inventory` SHALL devolver únicamente las filas de la sucursal `:id` (productos asignados a ella), incluyendo `isActive` por fila, y SHALL aceptar `status=active|inactive|all` (default `all`). Con `status=active` SHALL devolver filas con `branch_inventory.is_active=true` y `products.is_active=true`; `total` SHALL contar exactamente el conjunto filtrado.

#### Scenario: Solo productos de la sucursal
- **WHEN** se lista el inventario de Huajuapan y existe un producto asignado únicamente a Sarios
- **THEN** ese producto no aparece en `items` ni cuenta en `total`

#### Scenario: Filtro por estado
- **WHEN** se envía `?status=inactive`
- **THEN** solo aparecen filas inactivas en esa sucursal

## MODIFIED Requirements

### Requirement: Configurable inventory scope mode
El sistema SHALL soportar un modo de alcance de inventario a nivel de despliegue, controlado por la variable de entorno `INVENTORY_SCOPE_MODE`, con valores `general` (default: variable ausente o cualquier otro valor) y `branch`. El modo SHALL leerse solo en la capa de infraestructura; el dominio y los use cases lo reciben inyectado, nunca leen el entorno.

En ambos modos, una fila `branch_inventory` para `(branch_id, product_id)` representa que el producto ESTÁ ASIGNADO a esa sucursal (`quantity = 0` significa "asignado, sin stock"; la AUSENCIA de fila significa no disponible) y su `is_active` indica si está habilitado en ella. Esta asignación SHALL ser consumida siempre por el filtrado de catálogo (`products-api`, `catalog-pricing`, caché offline) y por los gates de venta/cotización (`pos-api`, `quotes-api`), independientemente del modo. El modo SHALL conservar únicamente su efecto sobre los movimientos: en `branch`, las salidas de venta no crean filas faltantes; en `general` se mantiene la auto-creación histórica de filas por movimientos. No se requiere migración de esquema para cambiar de modo.

#### Scenario: Modo general por defecto cuando no está definido
- **WHEN** `INVENTORY_SCOPE_MODE` no está definida
- **THEN** el sistema opera en `general` para movimientos, y el catálogo y los gates filtran por asignación activa por sucursal

#### Scenario: Valor no reconocido cae a general
- **WHEN** `INVENTORY_SCOPE_MODE` tiene un valor distinto de `branch`
- **THEN** el sistema usa `general` sin fallar al arranque

#### Scenario: Catálogo aislado también en modo general
- **WHEN** el modo es `general` y un producto no tiene fila en la sucursal consultada
- **THEN** el producto no se lista ni se puede vender en esa sucursal

#### Scenario: Cambiar de modo no altera datos
- **WHEN** se cambia `INVENTORY_SCOPE_MODE` y se reinicia
- **THEN** no se crea, elimina ni altera ninguna fila `branch_inventory` por el cambio en sí
