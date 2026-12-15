## Context

Ver proposal.md (HU 1 y 2). Estado actual: `products.is_active` global; `branch_inventory` (`@@unique[branchId,productId]`) sin estado; filtro `inventory some branchId` y gates (`isProductAvailableInBranch`) condicionados por `isBranchScopedInventory()` (`INVENTORY_SCOPE_MODE=branch`). Capas hexagonales y orden de handlers (Zod 400 → `enforceBranchScope` → use case) deben respetarse.

## Goals / Non-Goals

**Goals:**
- Estado por sucursal reversible sin perder stock (HU 1).
- Catálogo, POS, caché offline y gates aislados por sucursal en ambos modos (HU 2).

**Non-Goals:**
- Estado por sucursal de precios/dosificaciones; permisos nuevos; cambios en kardex/lotes; eliminar `INVENTORY_SCOPE_MODE` (se conserva para movimientos).

## Decisiones

1. **Columna `branch_inventory.is_active BOOLEAN NOT NULL DEFAULT true`** (HU 1). Migración aditiva y no destructiva: filas existentes quedan activas. Alternativa descartada: usar DELETE de la fila como "inactivo" (pierde stock/reorder/historial, no reversible).
2. **Estado efectivo = `products.is_active AND branch_inventory.is_active`** (HU 1, AC1.3). Reactivar global no toca filas por sucursal; evita reactivaciones inesperadas.
3. **PATCH existente de inventario acepta `isActive`** (HU 1). Reusa `UpdateBranchInventoryItemUseCase`, `inventory:write` y `enforceBranchScope` (CS1.1–1.2). Zod valida antes del scope. Errores sin revelar otras sucursales (CS1.3).
4. **Filtro de catálogo siempre por asignación activa** (HU 2): `PrismaProductRepository.findAll` con `branchId` aplica `inventory: { some: { branchId, isActive: true } }`; se elimina `branchScoped` de `ProductsController`/`ListProductsUseCase`/repos. `resolveScopedBranchId` se aplica siempre que llegue `branchId` (CS2.1–2.2). Mismo criterio en `catalog-pricing` (filtrado en servidor vía `BranchInventoryRepository.findActiveProductIdsByBranch`; el cliente además filtra en `catalogCache`).
5. **Gate unificado** (HU 1/2, CS2.3): `PosLookupService.isProductAvailableInBranch` exige fila activa; los use cases de pos/quotes dejan de recibir `branchScopedInventory` y siempre validan. `inventoryScope.ts` se conserva solo para la regla de movimientos (ventas no auto-crean fila en `branch`).
5b. **Edición de venta completada**: el gate solo valida productos que la venta aún no tenía (`existing.sale.items`); una venta histórica sigue siendo editable aunque un producto se haya inactivado después. Cotizaciones en `draft` siguen validando todas las líneas.
6. **Auto-asignación al crear producto en ambos modos** (AC2.4) para no crear productos invisibles.
7. **Listado de inventario**: `findAll` agrega `bi.is_active` y `status` (`active` = `bi.is_active AND p.is_active`); mismo SQL para `rows` y `count`.
8. **UI**: `Switch` y filtro existentes (`designer.md`); `_logic/services` con `fetchImpl`; componentes presentational sin fetch.

## Risks / Trade-offs

- **Modo `general` hoy permite vender productos sin fila** → tras el cambio quedan ocultos/bloqueados. Mitigación: script manual e idempotente `npm run backfill:branch-inventory` (dry-run por defecto; `-- --apply` inserta producto activo × sucursal activa con `quantity=0`, `ON CONFLICT DO NOTHING`). **No va en la migración**: si PROD opera en `INVENTORY_SCOPE_MODE=branch`, la ausencia de fila es intencional y un backfill automático la pisaría. Antes de desplegar: medir con el dry-run/SELECT de lectura en PROD (`cggfhiyxufjdzxzcxugo`) los pares sin fila, y decidir con el usuario si se ejecuta. La migración sólo agrega la columna (CI `migrate deploy`).
- **Backfill crea filas `quantity=0`** que aparecen en inventario y en alertas `quantity < reorder_point` (reorder 0 → sin alerta). Mitigación: verificar en test.
- **Drift de migraciones en prod** (2026-10-06) → verificar `_prisma_migrations` tras deploy.
- **Caché offline obsoleta** hasta el próximo sync y ventas encoladas rechazadas → error claro en la cola (spec offline-sync).
- **Performance**: `EXISTS` sobre `branch_inventory(branch_id, product_id)` ya indexado por el unique; sin N+1.

## Migration Plan

1. Migración: sólo `ADD COLUMN is_active` (sin backfill; el backfill es el script manual). 2. Desplegar código (filtro/gates). 3. Verificar conteos y smoke en preview. Rollback: revertir código; la columna aditiva es inocua; si se ejecutó el backfill, se puede deshacer borrando filas con `quantity=0` sin movimientos creadas en la ventana (documentar timestamp).

## Open Questions

- Ninguna bloqueante; se confirmará con SELECT en PROD el número de pares a backfillear antes del merge.
