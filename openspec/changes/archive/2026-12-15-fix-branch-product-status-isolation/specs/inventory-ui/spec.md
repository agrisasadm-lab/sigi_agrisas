## ADDED Requirements

### Requirement: Switch de estado por sucursal y filtro de estado en inventario
`/inventory` SHALL mostrar por fila un `Switch` "Activo en sucursal" (visible y operable solo con `can("inventory:write")`) que invoque `PATCH` con `isActive`, y un filtro de estado (Todos/Activos/Inactivos) que envíe `status`. El switch global de producto en Catálogos SHALL rotularse "Activo en catálogo — todas las sucursales".

#### Scenario: Inactivar desde la fila
- **WHEN** un usuario con `inventory:write` apaga el switch de un producto en la sucursal seleccionada
- **THEN** se llama al PATCH, la fila muestra estado inactivo y otras sucursales no cambian

#### Scenario: Sin permiso
- **WHEN** el usuario no tiene `inventory:write`
- **THEN** el switch no es operable

#### Scenario: Filtro de inactivos
- **WHEN** se elige "Inactivos"
- **THEN** se solicita `status=inactive` y se listan solo esas filas

#### Scenario: Sin conexión
- **WHEN** la app está offline
- **THEN** el switch de estado por sucursal se muestra deshabilitado, porque el PATCH requiere red
