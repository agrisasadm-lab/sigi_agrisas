## Historia de Usuario

| # | Rol | Tarea | Motivo | Criterios de Aceptación | Criterios de Seguridad |
|---|---|---|---|---|---|
| 1 | Usuario de sucursal sin `branches:access_all` con `reports:account_statements_read` | Como usuario de sucursal, quiero que Reportes › Estado de cuenta (resumen y detalle) muestre sólo clientes asignados a mi sucursal, para consultar únicamente la cartera de mi tienda | Hoy el resumen lista los 104 clientes del sistema (nombre, código, saldo, límite) y el detalle abre cualquier cliente por URL: fuga de cartera entre tiendas y causa principal del reporte en PROD | - Given operador de ZARIOZ, When abre el resumen, Then `total` y filas cuentan sólo clientes con membresía en ZARIOZ (también en PDF/XLSX)<br>- Given operador de ZARIOZ, When pide el detalle de un cliente sólo de PRADERA, Then 404<br>- Given admin bypass con `?branchId=PRADERA`, Then sólo clientes de PRADERA; sin `branchId`, todos<br>- Edge: cliente en ZARIOZ y PRADERA aparece para ambas sucursales | - Filtro en servidor dentro de la consulta de clientes (no post-filtrado)<br>- 404 en vez de 403 en detalle: no revela existencia<br>- `resolveScopedBranchId` sigue fijando la sucursal propia (403 ante `?branchId` ajeno) |
| 2 | Cajero con `payments:read` / `payments:create` | Como cajero, quiero que la deuda y el abono a cuenta sólo acepten clientes de la sucursal de la operación, para no consultar ni abonar a cuentas de otra tienda | `/customers/:id/payments` limita la sucursal pero no valida que el cliente pertenezca a ella: expone deuda ajena y permite abonos que descuadran la cartera de otra sucursal | - Given operador ZARIOZ, When GET deuda de cliente de PRADERA, Then 404<br>- Given operador ZARIOZ, When POST abono a cliente de PRADERA, Then 400 `CustomerNotAvailableInBranch`, sin folio consumido ni cambio de saldo<br>- Given admin con `branchId=PRADERA` y cliente de PRADERA, Then OK<br>- Given admin con `branchId=ZARIOZ` y cliente sólo de PRADERA, Then 400 | - Validación de escritura en el use case antes de la transacción (no se asigna folio RB)<br>- El error no menciona en qué sucursal sí está el cliente<br>- Orden del handler: Zod → scope → use case |
| 3 | Facturista / cajero con permisos de facturación o abono global | Como facturista, quiero que el buscador de clientes de facturación y abono global filtre por la sucursal de la operación, y que el backend rechace un receptor de otra sucursal al timbrar una venta, para no emitir CFDI a clientes ajenos | `CustomerPicker` en `StampSaleForm`, `PartialInvoiceForm` y `RegisterGlobalPaymentModal` no envía `branchId` (un bypass ve todos) y `StampInvoiceUseCase` acepta `customerId` de cualquier sucursal | - Given timbrar venta de ZARIOZ, When el picker busca, Then sólo clientes de ZARIOZ<br>- Given POST timbrado con `customerId` de PRADERA para venta de ZARIOZ, Then 400 `CustomerNotAvailableInBranch`, sin llamada al PAC<br>- Given sin `customerId` override, Then sin cambio<br>- Given factura parcial con sucursal elegida, Then picker filtra por ella<br>- Edge: admin sin sucursal elegida en abono global → picker muestra todos (`branchId={null}` explícito) | - Validación antes de timbrar (sin consumo de timbres)<br>- `branchId` prop obligatoria de `CustomerPicker`: omitirla no compila |
| 4 | Equipo de desarrollo | Como desarrollador, quiero que toda consulta a clientes use un helper único de visibilidad por sucursal y que un test falle si un módulo consulta `customers` sin él, para que la fuga no reaparezca | Cuatro changes previos corrigieron sucursal módulo por módulo; sin regla automatizada el siguiente módulo vuelve a consultar `customer` directo | - Given archivo en `src/` con `customer.findMany/count/findFirst` o `JOIN customers` fuera de la allowlist, When `npm test`, Then falla con ruta y línea<br>- Allowlist sólo encoge; cada entrada con justificación<br>- `PrismaCustomerRepository.findAll` usa el helper | - Helper = única fuente de la regla de membresía<br>- Sin cambio de schema ni de datos |

Nota: la reasignación de `branches:access_all` en roles de PROD (`tienda_chichicapam`, `operator`, `tecnicos`) queda fuera de este change: es decisión del administrador, ya reportada.

## Why

El reporte de PROD "todos los clientes se ven desde cualquier sucursal" tiene dos causas verificadas. (1) Configuración: tres roles no-admin tienen `branches:access_all` y, por diseño, ven todo — fuera de alcance. (2) Código: `add-customer-branch-membership` aplicó la membresía `customer_branches` sólo en `customers`, `pos` y `quotes`; el resto del sistema consulta `prisma.customer` directamente. Datos PROD verificados (sólo lectura): 104 clientes, cada uno con exactamente 1 sucursal, 0 huérfanos — la membresía es correcta, lo que falla es que no se aplica en todos los puntos de lectura/escritura.

Fugas confirmadas en código:
- **F1** `PrismaAccountStatementRepository.summary`: `customerWhere` sin membresía; `branchId` sólo filtra montos. Un usuario no-bypass ve los 104 clientes.
- **F2** `PrismaAccountStatementRepository.ledger`: detalle por id sin membresía.
- **F3** `PaymentsController.getAccountDebt` / `registerAccount`: no validan que el cliente pertenezca a la sucursal.
- **F4** `StampInvoiceUseCase.stampFromSale`: `input.customerId` override sin validar contra `sale.branchId`.
- **F5** UI: `CustomerPicker` sin `branchId` en `StampSaleForm`, `PartialInvoiceForm`, `RegisterGlobalPaymentModal`; la prop es opcional y olvidarla compila.

Los fixes previos fueron parches por módulo; sin un punto único y un guardarraíl automatizado, cada módulo nuevo reabre la fuga.

## What Changes

- Helper compartido `src/shared/infrastructure/customers/customerBranchScope.ts` (`customerInBranchWhere`, `isCustomerInBranch`) — única fuente de la regla de membresía; `PrismaCustomerRepository.findAll` lo reutiliza.
- Estado de cuenta: resumen filtra clientes por membresía cuando hay sucursal efectiva (JSON/PDF/XLSX); detalle devuelve 404 si el cliente no pertenece a la sucursal efectiva. (Historia 1)
- Abono a cuenta: GET deuda → 404 y POST abono → 400 `CustomerNotAvailableInBranch` si el cliente no pertenece a la sucursal de la operación. (Historia 2)
- Facturación: timbrar venta con `customerId` override de otra sucursal → 400 `CustomerNotAvailableInBranch` antes de llamar al PAC. (Historia 3)
- UI: `CustomerPicker.branchId` pasa a obligatorio (`string | null`); se propaga en facturación (venta, parcial) y abono global. (Historia 3)
- Test de arquitectura `tests/unit/architecture/customer-branch-scope.test.ts` con allowlist que sólo encoge. (Historia 4)
- Nota en `CLAUDE.md` (sección Branch scoping) sobre el helper obligatorio.

## Capabilities

### New Capabilities
_(ninguna)_

### Modified Capabilities
- `customers-api`: requirement transversal "Customer branch visibility" — todo módulo que lea o escriba sobre un cliente aplica la membresía de `customer_branches` vía helper único; guardarraíl automatizado.
- `account-statements-api`: resumen y detalle respetan membresía.
- `payments-api`: deuda/abono a cuenta respetan membresía.
- `billing-api`: timbrado de venta rechaza receptor de otra sucursal.
- `customers-ui`: `CustomerPicker` requiere `branchId`; facturación y abono global lo propagan.

## Impact

- **Nuevos**: `src/shared/infrastructure/customers/customerBranchScope.ts`, `src/modules/payments/domain/errors/CustomerNotAvailableInBranchError.ts`, test de arquitectura.
- **Modificados**: `reports/infrastructure/repositories/PrismaAccountStatementRepository.ts` (+ InMemory si existe), `payments` (controller, use cases de cuenta, repositorio/lookup), `billing` (`StampInvoiceUseCase`, `PrismaBillingLookupService`, controller mapeo 400), `customers/infrastructure/repositories/PrismaCustomerRepository.ts`, `app/(private)/pos/_blocks/CustomerPicker.tsx` + callers (`CartPanel`, `QuoteEmitPanel`, `StampSaleForm`, `PartialInvoiceForm`, `RegisterGlobalPaymentModal`).
- **Sin** migraciones, cambios de datos, permisos nuevos ni cambios en roles PROD.
- **APIs**: nuevos 404/400 en endpoints existentes para clientes ajenos; respuestas para clientes propios sin cambio.
