## Historia de Usuario

| # | Rol | Tarea | Motivo | Criterios de Aceptación | Criterios de Seguridad |
|---|---|---|---|---|---|
| 1 | Usuario con `inventory:write` (operador de su sucursal o admin con `branches:access_all`) | Como usuario, quiero marcar un producto como inactivo en una sucursal (p. ej. Huajuapan) y que el cambio afecte únicamente el inventario de esa sucursal, para gestionar la disponibilidad de cada sucursal sin apagar el producto en las demás (p. ej. Sarios). | Disponibilidad independiente por sucursal; hoy el único switch es global y apaga el producto en todas. | - **AC1.1** Given un producto asignado a Huajuapan y Sarios, When lo marco inactivo en Huajuapan, Then solo cambia `branch_inventory(Huajuapan, producto).is_active`; Sarios queda sin cambios.<br>- **AC1.2** Un producto inactivo en una sucursal no aparece en el catálogo/POS/caché offline de esa sucursal y se rechaza en venta, cotización, conversión y edición de venta (`ProductNotAvailableInBranch`).<br>- **AC1.3** Inactivar global (`products.is_active=false`) sigue apagando el producto en todas las sucursales; reactivarlo global NO reactiva las filas inactivas por sucursal (estado efectivo = global AND sucursal).<br>- **AC1.4** Reactivar en la sucursal conserva `quantity`, `reorderPoint` e historial (no se borra la fila).<br>- **AC1.5** Modelo revisado: el estado era global (`products.is_active`) y la asignación solo existía como fila de `branch_inventory` sin estado propio; queda documentado el modelo híbrido. | - **CS1.1** `PATCH /branches/:id/inventory/:productId` exige `inventory:write`; orden UUID+body (Zod 400) → `enforceBranchScope` (401/403) → use case.<br>- **CS1.2** Operador sin `branches:access_all` solo cambia estado en su sucursal (403 en otra).<br>- **CS1.3** Mensajes de error no revelan en qué otras sucursales existe el producto.<br>- **CS1.4** UI: switch por fila gated con `can("inventory:write")`. |
| 2 | Usuario con `inventory:read` / `products:read` de una sucursal | Como usuario, quiero que el inventario y el catálogo de una sucursal listen solo los productos asignados a esa sucursal (en cualquier modo de `INVENTORY_SCOPE_MODE`), para no ver ni vender productos de otras sucursales. | Catálogos por sucursal sin mezcla de información entre sucursales. | - **AC2.1** `GET /branches/:id/inventory` lista solo filas de esa sucursal, con su `isActive`; admite `?status=active\|inactive\|all` (default `all`).<br>- **AC2.2** `GET /products?branchId=` y `GET /branches/:id/catalog-pricing` devuelven solo productos asignados (fila en `branch_inventory`) y activos (global y sucursal), también con `INVENTORY_SCOPE_MODE=general`.<br>- **AC2.3** Producto sin fila en la sucursal no se lista ni se puede vender/cotizar ahí.<br>- **AC2.4** Al crear un producto se asigna (`quantity=0`, `isActive=true`) a todas las sucursales activas en ambos modos.<br>- **AC2.5** Sin `branchId` (admin global) el listado de productos no cambia. | - **CS2.1** `resolveScopedBranchId` fuerza `x-user-branch-id` a usuarios sin `branches:access_all`; nunca ven otra sucursal aunque envíen otro `branchId`.<br>- **CS2.2** `branchId` validado como UUID (400) antes del scope (403).<br>- **CS2.3** Gates de aplicación (no solo UI): no eludibles llamando la API directo. |

> Dos historias por INVEST: estado por sucursal (1) y aislamiento de listados/gates (2) son entregables independientes, pero comparten migración y se entregan juntas porque el aislamiento depende de `is_active`.

## Why

Hoy marcar un producto inactivo "en Huajuapan" lo apaga en todas las sucursales: `products.is_active` es global y `branch_inventory` no tiene estado propio. Además, el filtro por asignación (`inventory some branchId`) y los gates de venta/cotización solo se activan con `INVENTORY_SCOPE_MODE=branch`; en `general` el catálogo, POS y caché offline no filtran por sucursal, mezclando productos entre sucursales. `findAll` del inventario tampoco considera estado.

## What Changes

- **Estado por sucursal (HU 1)**: columna `branch_inventory.is_active BOOLEAN NOT NULL DEFAULT true`; `PATCH /branches/:id/inventory/:productId` acepta `isActive`; switch "Activo en sucursal" por fila en `/inventory`; estado efectivo = `products.is_active AND branch_inventory.is_active`. Aclarar etiqueta del switch global ("Activo en catálogo — todas las sucursales").
- **Listado de inventario (HU 2)**: devuelve `isActive` y filtro `?status=`.
- **Catálogo aislado (HU 2)**: `GET /products?branchId=`, `catalog-pricing` y caché offline filtran siempre por asignación + activo, sin depender de `INVENTORY_SCOPE_MODE`.
- **Gates (HU 1/2)**: venta, cotización, conversión y edición rechazan producto no asignado o inactivo en la sucursal en ambos modos.
- **Auto-asignación** al crear producto en ambos modos.
- **BREAKING (comportamiento en modo `general`)**: productos sin fila en `branch_inventory` dejan de verse/venderse en esa sucursal. Requiere decidir un backfill (script manual e idempotente, no automático) antes de desplegar (ver design.md).

## Capabilities

### New Capabilities

_(ninguna)_

### Modified Capabilities

- `inventory-api`: estado `isActive` por fila, PATCH y filtro `status`; modo de scope deja de condicionar filtro/gates.
- `products-api`: listado con `branchId` filtra siempre por asignación activa; auto-asignación en ambos modos.
- `pos-api`: gate de disponibilidad (asignado y activo en sucursal) en ambos modos.
- `quotes-api`: mismo gate en creación, actualización y conversión.
- `inventory-ui`: switch de estado por sucursal y filtro de estado.
- `offline-sync`: caché de catálogo solo con productos asignados y activos de la sucursal.

## Impact

- **Backend**: `prisma/schema.prisma` + migración aditiva; `src/modules/inventory/**` (entidad, DTO, `UpdateBranchInventoryItemUseCase`, `BranchInventoryController`, repos Prisma/InMemory); `src/modules/products/**` (`PrismaProductRepository.findAll`, `ProductsController`, `ListProductsUseCase`, `CreateProductUseCase`); `PosLookupService.isProductAvailableInBranch`; use cases de pos/quotes; `catalog-pricing` route; `src/shared/infrastructure/config/inventoryScope.ts`.
- **Frontend**: `app/(private)/inventory/**`, `ProductGeneralTab`, `app/_lib/offline/catalogCache.ts`.
- **Datos/prod**: migración y backfill en PROD solo vía CI `migrate deploy`; validar con SELECT de lectura.
- **Fuera de alcance**: estado por sucursal de precios/dosificaciones; permisos nuevos; cambios a kardex/lotes.
