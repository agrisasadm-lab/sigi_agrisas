## 1. Estado efectivo en inventario (backend)

- [x] 1.1 Añadir `productIsActive` a `BranchInventoryView` y `BranchInventoryDto`, y mapearlo en el mapper de use cases
- [x] 1.2 `PrismaBranchInventoryRepository`: seleccionar `p.is_active AS "productIsActive"` en `findAll` y poblarlo en los `include` de `findByBranchAndProduct`/update/create (`product: { select: { code, name, isActive } }`)
- [x] 1.3 `InMemoryBranchInventoryRepository` y fixtures de tests: poblar `productIsActive`
- [x] 1.4 Tests unitarios: DTO expone `productIsActive`; fila con producto inactivo + `isActive:true` (spec `inventory-api`)

## 2. Estado efectivo en inventario (UI)

- [x] 2.1 `_logic/types/{api,domain}.ts` y mapper del servicio: añadir `productIsActive`; `catalogCache.ts` lo rellena con `true`
- [x] 2.2 `InventoryTable.tsx`: badge "Inactivo (catálogo)" y switch deshabilitado cuando `!productIsActive`; usuarios de solo lectura ven estado efectivo (usar primitivas de `designer.md`, sin hex ni clases fuera de escala)
- [x] 2.3 Tests RTL de `InventoryTable`: 4 combinaciones (rama×catálogo), con y sin `inventory:write`
- [x] 2.4 Correr guardarraíl `tests/unit/ui/design-system/tokens.test.ts`

## 3. Backfill seguro y chequeo

- [x] 3.1 Extraer parseo de argumentos y guardia PROD a un módulo puro (flags `--branch`, `--all-branches`, `--apply`, `--check`, `--allow-prod`; host sin credenciales)
- [x] 3.2 `backfill-branch-inventory.ts`: exigir alcance, imprimir host y alcance, abortar en PROD sin `--allow-prod`, acotar el SQL por `--branch`, implementar `--check` (exit 1 si faltantes)
- [x] 3.3 Tests unitarios del módulo puro: sin alcance, ambos flags a la vez, ref PROD en `DATABASE_URL`/`DIRECT_URL`, `--allow-prod`, host sin credenciales
- [x] 3.4 Documentar en el encabezado del script el uso nuevo; verificado solo en dev/test (`qzzjpyepggwautckqeex`): sin alcance aborta, dry-run y `--check` (exit 1, 5060 faltantes); el `INSERT` acotado por sucursal se probó dentro de una transacción con rollback (613 insertadas, 2.ª corrida 0, otras sucursales intactas) para no persistir filas en dev

## 4. Specs y verificación

- [x] 4.1 `nvm use`: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` — todo verde salvo `RolesPage.test.tsx`, que falló una vez en la suite completa y pasa 8/8 aislado (con y sin estos cambios): flaky bajo carga, ajeno a este change
- [x] 4.2 Verificación visual con Playwright en dev/test (Matriz, filtro Inactivos, `*ADHECID 1 L*`): producto inactivo en catálogo con rama activa muestra badge y switch deshabilitado
- [x] 4.3 `opsx:verify`
- [x] 4.4 Push y PR contra `develop` (sin merge)

## 5. Sugerencias de `opsx:verify`

- [x] 5.1 Backfill: imprimir ref del proyecto y exigir `--allow-unknown` en destinos no reconocidos, con tests
- [x] 5.2 `InventoryPage`: estado "Sin resultados" cuando hay filtros activos, con tests RTL
- [x] 5.3 `tsc`, lint, build y suite completa

## Seguimiento fuera del change

Ejecutar el backfill/`--check` en PROD requiere autorización explícita del usuario y no bloquea el archivo de este change.
