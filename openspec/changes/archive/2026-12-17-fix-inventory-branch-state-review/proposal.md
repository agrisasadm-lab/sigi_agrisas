## Why

El code-review del PR #120 (`fix-branch-product-status-isolation`) encontró tres defectos reales, verificados contra el código: (1) el switch "Activo en sucursal" miente para productos inactivos en catálogo; (2) el script de backfill puede correrse contra PROD sin ninguna barrera y sin acotar sucursal; (3) la migración que vuelve obligatoria la asignación activa no tiene paso de despliegue ni chequeo que avise cuando faltan filas, de modo que POS y cotizaciones pueden quedar vacíos tras el deploy.

## What Changes

- **Estado efectivo en inventario**: el DTO de inventario expone `productIsActive` (estado global de `products.is_active`) además de `isActive` (flag de sucursal). En `/inventory`, una fila con `productIsActive=false` muestra badge "Inactivo (catálogo)" y su switch queda deshabilitado; el estado efectivo es `isActive && productIsActive`. El filtro `status` del endpoint no cambia.
- **Backfill seguro** (`prisma/seeds/backfill-branch-inventory.ts`): exige `--branch <id>` o `--all-branches` (tanto en dry-run como en `--apply`), imprime el host destino (sin credenciales) y el alcance, y se niega a correr si `DATABASE_URL`/`DIRECT_URL` apuntan al proyecto PROD (`cggfhiyxufjdzxzcxugo`) salvo `--allow-prod`. Se añade modo `--check` (solo lectura) que sale con código 1 si hay pares sucursal activa × producto activo sin fila.
- **Deploy obligatorio**: el backfill pasa a ser un paso documentado y verificable del despliegue de la migración `20261214000001_add_branch_inventory_is_active` (dry-run/`--check` antes y después), en `design.md` y en la spec `inventory-api`. La migración NO cambia (la ausencia de fila puede ser intencional en `INVENTORY_SCOPE_MODE=branch`).

No hay cambios **BREAKING**: `productIsActive` es un campo aditivo del DTO.

## Capabilities

### New Capabilities
(ninguna)

### Modified Capabilities
- `inventory-api`: el DTO de inventario incluye `productIsActive`; nuevo requirement de backfill/chequeo de asignaciones como paso obligatorio de despliegue.
- `inventory-ui`: el switch por sucursal refleja el estado efectivo y se deshabilita con badge cuando el producto está inactivo en catálogo.

## Impact

- Backend: `BranchInventoryView`/`BranchInventoryDto`, `PrismaBranchInventoryRepository` (select `p.is_active`), `InMemoryBranchInventoryRepository`, mapper.
- Frontend: `app/(private)/inventory/_logic/types/{api,domain}.ts`, `_blocks/InventoryTable.tsx`, mapper de servicio; cache offline (`catalogCache.ts`) rellena `productIsActive=true` (solo guarda activos).
- Tooling: `prisma/seeds/backfill-branch-inventory.ts`, script npm `backfill:branch-inventory`.
- Tests: repo Prisma/InMemory, DTO, `InventoryTable`, script de backfill (parseo de flags y guardia PROD).
- Fuera de alcance: hallazgos 4-6 del review (manejo de error del toggle, guard de `paginate`, purga de caché de clientes/folios/formas de pago).
