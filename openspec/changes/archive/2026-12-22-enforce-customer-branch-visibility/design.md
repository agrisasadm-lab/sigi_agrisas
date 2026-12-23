## Context

Ver proposal.md (Historia de Usuario y Why con fugas F1–F5). Estado actual relevante:

- `customer_branches` (N:M) existe y está correcta en PROD (104 clientes, 1 membresía c/u, 0 huérfanos).
- Membresía aplicada hoy en: `PrismaCustomerRepository.findAll` (filtro inline `branches: { some: { branchId } }`), `CustomersController.assertCustomerVisible`, `CreateSaleUseCase`, `EditCompletedSaleUseCase`, `CreateQuoteUseCase` (vía `PosLookups.getCustomer().branchIds`).
- Sin membresía: `PrismaAccountStatementRepository.{summary,ledger}` y el recibo de anticipo; `GetCustomerAccountDebtUseCase` / `RegisterAccountPaymentUseCase` (repo `PaymentRepository.getAccountDebt` / `createAccountCompleted`); `StampInvoiceUseCase.stampFromSale` (`input.customerId` override, `BillingLookupService.findCustomer` sin `branchIds`).
- UI: `CustomerPicker` (`app/(private)/pos/_blocks/CustomerPicker.tsx`) con `branchId?` opcional; sin pasarlo en `StampSaleForm`, `PartialInvoiceForm`, `RegisterGlobalPaymentModal`. `SaleOption` de facturación (`billing/_logic/services/searchSales.ts`) no expone `branchId` de la venta.
- `resolveScopedBranchId` ya entrega la sucursal efectiva (propia para no-bypass, `?branchId` o `undefined` para bypass). No se toca.

## Goals / Non-Goals

**Goals:**
- Un único punto de verdad para "cliente visible en sucursal X" consumido por todos los módulos (Historias 1–4).
- Guardarraíl automatizado que haga fallar la suite ante nuevas consultas de cliente sin scope (Historia 4).
- `CustomerPicker` no puede usarse sin declarar sucursal (Historia 3).

**Non-Goals:**
- Cambiar roles/permisos en PROD (`branches:access_all` en `tienda_chichicapam`, `operator`, `tecnicos`) — decisión del admin.
- Cambios de schema, migraciones o datos.
- Validar membresía en módulos que operan sobre una venta ya scoped sin elegir cliente (devoluciones, waybills, cancelaciones): el cliente sale de la venta, cuya sucursal ya se valida.
- Factura standalone/parcial en backend: el receptor viaja inline (sin `customerId`), no hay cliente del catálogo que validar; sólo se corrige su picker.

## Decisions

**D1. Helper compartido en `src/shared/infrastructure/customers/customerBranchScope.ts` (Historia 4, CS "helper = única fuente").**
```ts
export function customerInBranchWhere(branchId?: string | null): Prisma.CustomerWhereInput
// => branchId ? { branches: { some: { branchId } } } : {}
export async function isCustomerInBranch(db: PrismaClient | Prisma.TransactionClient, customerId: string, branchId: string): Promise<boolean>
// => count(customer_branches where customerId, branchId) > 0
```
Infraestructura (Prisma), igual que `src/shared/infrastructure/folios/allocateFolio.ts`. Los use cases no lo importan: lo consumen los repos/lookups Prisma, y los use cases reciben el booleano/branchIds vía sus puertos. Alternativa descartada: método en `CustomerRepository` inyectado en payments/billing/reports — acopla módulos entre sí y crea ciclos de DI (el proyecto ya evita importar containers ajenos).

**D2. Estado de cuenta (Historia 1).** `summary`: `customerWhere = { ...filtros, ...customerInBranchWhere(filters.branchId) }` en `count` y `findMany` — filtro en servidor, cubre JSON/PDF/XLSX porque todos pasan por `summary`. `ledger` y el lookup del recibo de anticipo: `findFirst({ where: { id, ...customerInBranchWhere(branchId) } })` → `null` → el controller ya mapea `null` a 404 (no revela existencia, CS). `resolveScopedBranchId` intacto ⇒ `?branchId` ajeno sigue 403.

**D3. Abono a cuenta (Historia 2).** Error de dominio `CustomerNotAvailableInBranchError` en `payments/domain/errors` (patrón duplicado por módulo, igual que `pos`/`quotes`). Puerto `PaymentRepository` gana `assertCustomerInBranch(customerId, branchId): Promise<void>`: lanza `CustomerNotFoundError` si el cliente no existe y `CustomerNotAvailableInBranchError` si no tiene membresía (impl Prisma usa `isCustomerInBranch` de D1; InMemory lee `branchIds` del cliente sembrado, sin definir = visible en todas). Se eligió `assert` en lugar de un booleano para conservar el 404 de cliente inexistente, que un `false` no distingue de "cliente de otra sucursal".
- `GetCustomerAccountDebtUseCase`: con `branchId` no nulo y sin membresía → `CustomerNotFound` (→ 404).
- `RegisterAccountPaymentUseCase`: chequeo **antes** de `createAccountCompleted` ⇒ no se asigna folio RB ni se tocan saldos (CS integridad). Sin membresía → `CustomerNotAvailableInBranchError` → controller 400 `{"error":"CustomerNotAvailableInBranch"}`, mensaje sin nombre de otra sucursal (CS).
- Orden en controller sin cambios: Zod (400) → `resolveScopedBranchId` (401/403) → use case.

**D4. Facturación de venta (Historia 3).** `CustomerForBilling` gana `branchIds: string[]` (`PrismaBillingLookupService.findCustomer` incluye `branches`). En `stampFromSale`, si `input.customerId` está presente y `!customer.branchIds.includes(sale.branchId)` → `CustomerNotAvailableInBranchError` (`billing/domain/errors`) **antes** de `validateReceiver` y de cualquier llamada al PAC (CS sin consumo de timbres). Controller mapea a 400. Sin override, no se valida (el cliente de la venta ya se validó al crearla; validar ahí rompería ventas legacy cuyo cliente cambió de sucursal).

**D5. `CustomerPicker.branchId: string | null` obligatorio (Historia 3, CS "omitir no compila").** `null` explícito = sin filtro (sólo tiene efecto para bypass; para no-bypass el backend fuerza su sucursal igual). Callers:
- `CartPanel`, `QuoteEmitPanel`: ya pasan `selectedBranchId` (ajustar a `?? null` si el tipo era `undefined`).
- `StampSaleForm`: `SaleOption` gana `branchId` (la respuesta de `/sales` ya incluye `branchId`); `useStampSaleForm` guarda `saleBranchId`. Con `initialSaleId` (entrada desde detalle de venta) se toma de la venta precargada. Sin venta elegida el picker no se muestra (comportamiento actual: sólo con `form.saleId`).
- `PartialInvoiceForm`: `effectiveBranchId` ya existe.
- `RegisterGlobalPaymentModal`: `form.branchId || null`.
Alternativa descartada: default interno al `branchId` del JWT — esconde el bug en bypass (admin facturando venta de otra sucursal vería los clientes de la suya).

**D6. Test de arquitectura `tests/unit/architecture/customer-branch-scope.test.ts` (Historia 4).** Recorre `src/**/*.ts(x)` (excluye tests), busca `\.customer\.(findMany|count|findFirst)\b` y `/join\s+customers\b/i`. Falla si el archivo no importa `customerBranchScope` y no está en `ALLOWLIST: Record<path, justificación>`. Allowlist inicial: `PrismaSalesByProductRepository.ts` (join cuelga de `sales` ya filtrado por sucursal), `PrismaPaymentRepository.ts` (join de historial de abonos scoped por `cp.branch_id`) — se validará cada entrada al implementar. Mismo estilo que `tests/unit/ui/design-system/tokens.test.ts`. `findUnique` por id no se escanea: las lecturas por id se protegen en el caso de uso (D2–D4) y escanearlas daría falsos positivos en transacciones internas (`PrismaSaleRepository` sobre ventas ya scoped).

**D7. Spec transversal + CLAUDE.md.** Requirement en `customers-api`; línea en CLAUDE.md › Branch scoping: "Toda consulta a `customers` usa `src/shared/infrastructure/customers/customerBranchScope.ts`; guardarraíl en `tests/unit/architecture/`".

## Risks / Trade-offs

- [Cliente con historial en una sucursal pero membresía removida por admin] → su desglose/abono en esa sucursal pasa a 404/400. Mitigación: es el comportamiento pedido (membresía = fuente de verdad); admin puede re-asignar desde el catálogo.
- [Test por regex puede tener falsos positivos/negativos] → Mitigación: allowlist con justificación; complementado con tests de controller por endpoint.
- [Cambio de tipo en `CustomerPicker` rompe callers] → intencional; `npm run build` lo detecta y todos los callers se ajustan en este change.
- [Roles no-admin con bypass siguen viendo todo] → fuera de alcance; documentado en proposal.

## Migration Plan

Sin migración de datos. Deploy normal vía PR contra `develop`. Rollback = revert del PR (sin efectos persistentes).
