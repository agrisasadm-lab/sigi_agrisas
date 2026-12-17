## MODIFIED Requirements

### Requirement: Estado activo por sucursal en el inventario
El sistema SHALL almacenar en cada fila de `branch_inventory` un estado `isActive` (boolean, default `true`) independiente de `products.is_active`. `PATCH /api/v1/admin/branches/:id/inventory/:productId` (permiso `inventory:write`) SHALL aceptar `isActive` y modificar únicamente esa fila `(branchId, productId)`; no SHALL alterar `quantity`, `reservedQuantity`, `reorderPoint` ni filas de otras sucursales. El estado efectivo de un producto en una sucursal SHALL ser `products.is_active AND branch_inventory.is_active`. Reactivar `products.is_active` NO SHALL modificar `branch_inventory.is_active`. El DTO de inventario SHALL incluir `isActive` (flag de la sucursal) y `productIsActive` (valor actual de `products.is_active`), de modo que el cliente pueda derivar el estado efectivo.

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

#### Scenario: El DTO expone el estado global del producto
- **WHEN** `products.is_active=false` y `branch_inventory.is_active=true` para una fila listada o devuelta por PATCH
- **THEN** el DTO trae `isActive:true` y `productIsActive:false`

## ADDED Requirements

### Requirement: Backfill de asignaciones de sucursal como paso obligatorio de despliegue
Dado que los gates de catálogo, venta y cotización filtran siempre por asignación activa en `branch_inventory`, el despliegue de la migración `20261214000001_add_branch_inventory_is_active` SHALL incluir, como paso documentado y obligatorio, revisar (dry-run/`--check`) y aplicar el backfill de asignaciones cuando el entorno operaba en modo `general`. El script `backfill:branch-inventory` SHALL exigir `--branch <id>` o `--all-branches`, SHALL imprimir el host y el ref del proyecto destino (sin credenciales) y el alcance antes de operar, y SHALL negarse a correr si `DATABASE_URL` o `DIRECT_URL` apuntan al proyecto PROD (`cggfhiyxufjdzxzcxugo`) salvo `--allow-prod`. SHALL negarse también cuando el destino no es PROD y alguna URL no es del proyecto dev/test (`qzzjpyepggwautckqeex`), salvo `--allow-unknown`; `--allow-unknown` NO SHALL habilitar PROD. El script SHALL ofrecer un modo de solo lectura (`--check`) que termina con código distinto de 0 cuando existen pares (sucursal activa × producto activo) sin fila. La migración NO SHALL insertar filas.

#### Scenario: Sin alcance explícito no corre
- **WHEN** se ejecuta el script sin `--branch` ni `--all-branches`
- **THEN** termina con error y mensaje de uso, sin consultar ni escribir

#### Scenario: Alcance por sucursal
- **WHEN** se ejecuta con `--branch <id> --apply`
- **THEN** solo se insertan filas faltantes (`quantity=0`, `is_active=true`) para esa sucursal; las demás no cambian

#### Scenario: Host visible antes de operar
- **WHEN** el script arranca con alcance válido
- **THEN** imprime el host, el ref del proyecto y el alcance, sin contraseña ni otro dato del usuario de conexión

#### Scenario: Guardia de PROD
- **WHEN** `DATABASE_URL` o `DIRECT_URL` contienen el ref `cggfhiyxufjdzxzcxugo` y no se pasa `--allow-prod`
- **THEN** el script termina con error sin ejecutar ninguna consulta

#### Scenario: Guardia de destino desconocido
- **WHEN** el destino no es PROD ni dev/test y no se pasa `--allow-unknown`
- **THEN** el script termina con error sin ejecutar ninguna consulta

#### Scenario: Chequeo post-deploy
- **WHEN** se ejecuta `--check` y existen pares sucursal activa × producto activo sin fila
- **THEN** imprime el conteo y sale con código 1; si no hay faltantes sale con 0 sin escribir

#### Scenario: Idempotencia
- **WHEN** `--apply` se ejecuta dos veces con el mismo alcance
- **THEN** la segunda inserta 0 filas
