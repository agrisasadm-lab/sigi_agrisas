## 1. Tests primero (rojo)

- [x] 1.1 `InMemory/PrismaBranchInventoryRepository`: `isActive` por fila, `findAll` con `status`, `update` no toca otras filas — AC1.1, AC1.4, AC2.1
- [x] 1.2 `UpdateBranchInventoryItemUseCase`/`BranchInventoryController`: PATCH `isActive`, orden 400→403, sin `inventory:write` → 403 — CS1.1, CS1.2
- [x] 1.3 `ListProductsUseCase`/`PrismaProductRepository`/`ProductsController`: con `branchId` filtra asignado+activo en modos `general` y `branch`; sin `branchId` global — AC2.2, AC2.3, AC2.5, CS2.1, CS2.2
- [x] 1.4 `CreateSaleUseCase`, `EditCompletedSaleUseCase`, `Create/Update/ConvertQuoteUseCase`: `ProductNotAvailableInBranch` por fila inexistente o inactiva en ambos modos — AC1.2, AC2.3, CS2.3
- [x] 1.5 `CreateProductUseCase`: auto-asignación en modo `general` — AC2.4
- [x] 1.6 Estado efectivo: global off/on no revierte filas por sucursal — AC1.3
- [x] 1.7 UI `InventoryTable`: switch gated por `inventory:write`, filtro de estado; servicio `updateInventoryItem` con `isActive` — CS1.4
- [x] 1.8 `catalogCache`: caché solo con asignados+activos (filtra precios/dosificaciones de `catalog-pricing` en cliente) — AC1.2, AC2.2

## 2. Datos

- [x] 2.1 `schema.prisma` + migración `add_branch_inventory_is_active` (sólo columna; backfill NO va en la migración)
- [x] 2.3 Script manual `prisma/seeds/backfill-branch-inventory.ts` (`npm run backfill:branch-inventory`, dry-run por defecto, `--apply` inserta); fuera de `seed:all`
- [x] 2.2 `npx prisma generate`; verificar migración contra dev/test (`qzzjpyepggwautckqeex`), nunca prod directo

## 3. Backend

- [x] 3.1 Entidad/DTO/mapper/`UpdateBranchInventoryData` con `isActive`; repos Prisma + InMemory
- [x] 3.2 `findAll` inventario: `isActive` + `status` (rows y count consistentes)
- [x] 3.3 `UpdateBranchInventoryItemUseCase` + `BranchInventoryController` (Zod `isActive`)
- [x] 3.4 Productos: quitar `branchScoped`; filtro `isActive` de asignación siempre; scope siempre con `branchId`
- [x] 3.5 `catalog-pricing`: el servidor devuelve precios/dosificaciones sin filtrar por asignación; el cliente (`catalogCache`) filtra por productos asignados+activos
- [x] 3.6 `isProductAvailableInBranch` exige fila activa; use cases pos/quotes sin flag `branchScopedInventory`; DI actualizado
- [x] 3.7 Auto-asignación al crear producto en ambos modos; `inventoryScope.ts` solo para movimientos

## 4. Frontend

- [x] 4.1 Servicios/hooks de inventario: `isActive` en PATCH, `status` en listado
- [x] 4.2 `InventoryTable`/`InventoryPage`: `Switch` "Activo en sucursal" + filtro de estado (presentational, tokens de `designer.md`)
- [x] 4.3 `ProductGeneralTab`: etiqueta "Activo en catálogo — todas las sucursales"
- [x] 4.4 `catalogCache.ts`: reconciliar caché local (eliminar inactivos/desasignados); error claro para ventas encoladas rechazadas

## 5. Verificación

- [x] 5.1 `source ~/.nvm/nvm.sh && nvm use && npm test && npx tsc --noEmit && npm run build`
- [x] 5.2 Playwright en dev/test: inactivar en una sucursal → otra intacta; catálogo/POS/inventario por sucursal (declarar test/dev)
- [x] 5.3 Medir con SELECT de lectura (PROD) pares sin fila a backfillear; reportar antes de PR — medido 2026-12-14 (solo lectura): 2688 de 4674 pares activos sin fila; cada sucursal tiene 251–513 de 779 productos asignados → ausencia intencional (modo `branch`). **Decisión: NO ejecutar el backfill en PROD.**
- [x] 5.4 `qa-verify` y `opsx:verify`
- [x] 5.5 PR contra `develop`; no archivar ni mergear sin indicación explícita

## 6. Hallazgos de `opsx:verify` (corregidos)

- [x] 6.1 `ListBranchCatalogPricingUseCase`: filtrar precios y dosificaciones en servidor a productos asignados y activos en la sucursal (`findActiveProductIdsByBranch` en el port, `InMemory` y `Prisma`); tests de exclusión (no asignado, inactivo en sucursal, inactivo global, reactivación)
- [x] 6.2 `syncEngine` + `rejectionMessages.ts`: mensaje accionable en español para `ProductNotAvailableInBranch` en la cola; resto de 4xx intacto; test de venta encolada
- [x] 6.3 `EditCompletedSaleUseCase`: el gate solo aplica a productos nuevos en la venta; tests de ambos casos
