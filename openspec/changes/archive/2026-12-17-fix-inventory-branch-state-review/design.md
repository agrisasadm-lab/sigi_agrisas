## Context

Ver `proposal.md` (Why). Estado actual verificado:

- `PrismaBranchInventoryRepository.findAll` filtra `status=inactive` con `bi.is_active = FALSE OR p.is_active = FALSE`, pero el `SELECT` y `BranchInventoryDto` solo devuelven `bi.is_active`. La UI (`InventoryTable.tsx`) pinta el switch con `item.isActive`: una fila con producto inactivo en catálogo aparece bajo "Inactivos" con el switch encendido.
- `prisma/seeds/backfill-branch-inventory.ts` hace `CROSS JOIN` de todas las sucursales activas × productos activos sin alcance ni guardia de entorno; carga `.env.local` y cae a `.env`.
- La migración `20261214000001_add_branch_inventory_is_active` solo agrega la columna (a propósito: la ausencia de fila puede ser intencional con `INVENTORY_SCOPE_MODE=branch`). Los gates de catálogo/POS/cotización ya exigen asignación activa, así que un entorno en modo `general` sin backfill pierde productos en POS al desplegar.

## Goals / Non-Goals

**Goals:**
- Que la UI muestre el estado efectivo y no permita "reactivar" desde inventario algo que sigue oculto por el catálogo.
- Que el backfill sea imposible de ejecutar por accidente (alcance explícito, host visible, bloqueo de PROD) y verificable (`--check`).
- Que el paso de backfill quede escrito como parte del deploy.

**Non-Goals:**
- Cambiar la migración, el modo de alcance de inventario o los gates de POS/cotizaciones.
- Hallazgos 4-6 del review (toast/rollback del toggle, guard de `paginate`, purga de caché de clientes/folios/formas de pago).
- Ejecutar el backfill contra ningún entorno como parte de este change.

## Decisions

1. **`productIsActive` aditivo en el DTO, `isActive` conserva su semántica (flag de sucursal).** El cliente deriva `effective = isActive && productIsActive`. Alternativa descartada: devolver un solo `effectiveActive` — oculta cuál de las dos banderas bloquea y rompe el PATCH, que opera solo sobre la bandera de sucursal.
2. **Badge + switch deshabilitado en la fila**, no ocultar la fila: el filtro "Inactivos" ya la lista y el usuario necesita saber por qué sigue sin venderse. Usuarios de solo lectura ven el badge de estado efectivo.
3. **`productIsActive` en caché offline = `true`** (el caché solo guarda productos activos asignados, spec `offline-sync`); sin cambio de esquema Dexie ni versión de DB.
4. **Backfill: flags explícitos en lugar de confirmación interactiva** (corre en CI/terminales no interactivas). `--branch <id>` o `--all-branches` obligatorios también en dry-run para que el conteo reportado corresponda al alcance real. Host: se parsea la URL y se imprime solo `hostname`/ref, nunca usuario ni contraseña. Guardia PROD: si `DATABASE_URL` o `DIRECT_URL` contienen `cggfhiyxufjdzxzcxugo` y falta `--allow-prod`, aborta antes de crear consultas (CLAUDE.md: seeds en PROD prohibidos sin autorización explícita).
5. **`--check` como chequeo del deploy** en vez de un health-check en runtime: evita acoplar la app a una consulta costosa en arranque y reutiliza el conteo existente. Sale con 1 si hay faltantes (usable en pipeline).
6. **Lógica pura testeable**: parseo de argumentos y guardia PROD en un módulo exportado (`prisma/seeds/lib/backfillArgs.ts` o similar) con tests unitarios; el `main` queda delgado.

7. **Destino desconocido exige `--allow-unknown`** (sugerencia de `opsx:verify`): dev/test solo si todas las URLs presentes son del ref dev; cualquier otro proyecto o una base local requiere el flag. Se imprime el ref porque el host del pooler no identifica el proyecto.
8. **Estado vacío con filtros**: "Sin resultados" separado de "sin productos asignados".

## Risks / Trade-offs

- `--all-branches` sigue pudiendo pisar exclusiones intencionales en `INVENTORY_SCOPE_MODE=branch` → se mitiga con la documentación de deploy (revisar dry-run antes) y con que el alcance sea explícito; no se detecta el modo desde la BD.
- `--allow-prod` existe como escape: queda como decisión humana explícita; no se usa en este change.
- Añadir `productIsActive` toca todos los constructores de `BranchInventoryView` (repos InMemory, tests): riesgo de mock desactualizado → tipado estricto lo detecta en `tsc`.

## Migration Plan

Orden de despliegue de `20261214000001_add_branch_inventory_is_active` en un entorno en modo `general`: (1) `prisma migrate deploy`; (2) `backfill:branch-inventory -- --all-branches` (dry-run) y revisar conteo; (3) `-- --all-branches --apply` solo con autorización explícita si es PROD; (4) `-- --all-branches --check` debe salir 0. Rollback: la columna es aditiva; el backfill solo inserta filas `quantity=0` (borrables por `(branch_id, product_id)` con `quantity=0` y sin movimientos).

## Open Questions

Ninguna bloqueante.
