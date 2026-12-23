## 1. Helper compartido (D1, Historia 4)

- [x] 1.1 Crear `src/shared/infrastructure/customers/customerBranchScope.ts` con `customerInBranchWhere(branchId?)` e `isCustomerInBranch(db, customerId, branchId)`
- [x] 1.2 Tests unitarios del helper (where vacío sin branch; where con `branches.some`; `isCustomerInBranch` true/false con Prisma mockeado)
- [x] 1.3 `PrismaCustomerRepository.findAll`: reemplazar el filtro inline por `customerInBranchWhere`; tests existentes de customers en verde sin cambios

## 2. Estado de cuenta (D2, Historia 1)

- [x] 2.1 `PrismaAccountStatementRepository.summary`: aplicar `customerInBranchWhere(filters.branchId)` en `count` y `findMany`
- [x] 2.2 `ledger` y lookup del recibo de anticipo: buscar cliente con `findFirst({ id, ...customerInBranchWhere(branchId) })` ⇒ `null` ⇒ 404
- [x] 2.3 Ajustar repositorio InMemory / fakes de reportes si existen para reflejar membresía
- [x] 2.4 Tests de controller/repositorio: no-bypass sólo ve clientes propios (JSON y PDF/XLSX comparten fuente); desglose de cliente ajeno 404; bypass con `?branchId` filtra; bypass sin filtro ve todos; cliente multi-sucursal visible en ambas; `?branchId` ajeno 403

## 3. Abono a cuenta (D3, Historia 2)

- [x] 3.1 Crear `src/modules/payments/domain/errors/CustomerNotAvailableInBranchError.ts`
- [x] 3.2 `PaymentRepository`: agregar `isCustomerInBranch(customerId, branchId)`; implementar en `PrismaPaymentRepository` (vía helper) e `InMemoryPaymentRepository`
- [x] 3.3 `GetCustomerAccountDebtUseCase`: con `branchId` y sin membresía ⇒ error de no encontrado (404)
- [x] 3.4 `RegisterAccountPaymentUseCase`: validar membresía antes de `createAccountCompleted` ⇒ `CustomerNotAvailableInBranchError`
- [x] 3.5 `PaymentsController`: mapear `CustomerNotAvailableInBranchError` a 400 `{"error":"CustomerNotAvailableInBranch"}` sin mencionar otras sucursales; orden Zod → scope → use case intacto
- [x] 3.6 Tests (InMemory + controller): deuda ajena 404; abono ajeno 400 sin folio ni cambio de saldos; admin con branch del cliente OK; admin con branch distinta 400

## 4. Facturación de venta (D4, Historia 3 backend)

- [x] 4.1 Agregar `CustomerNotAvailableInBranchError` a `src/modules/billing/domain/errors.ts` (archivo único de errores del módulo)
- [x] 4.2 `CustomerForBilling` + `PrismaBillingLookupService.findCustomer`: incluir `branchIds`; actualizar fakes de tests de billing
- [x] 4.3 `StampInvoiceUseCase.stampFromSale`: si hay `input.customerId` y no tiene membresía en `sale.branchId` ⇒ lanzar error antes de `validateReceiver`/PAC
- [x] 4.4 Controller de billing: mapear a 400 `{"error":"CustomerNotAvailableInBranch"}`
- [x] 4.5 Tests: receptor de otra sucursal ⇒ 400 y PAC no invocado, sin factura persistida; sin override ⇒ comportamiento actual

## 5. UI: CustomerPicker con sucursal obligatoria (D5, Historia 3 UI)

- [x] 5.1 `CustomerPicker.branchId: string | null` obligatorio; pasar `branchId ?? undefined` al hook de búsqueda
- [x] 5.2 `CartPanel` y `QuoteEmitPanel`: ajustar al tipo nuevo
- [x] 5.3 Billing: `SaleOption` + `searchSales` exponen `branchId`; `useStampSaleForm` guarda `saleBranchId` (también al precargar `initialSaleId`); `StampSaleForm` lo pasa al picker
- [x] 5.4 `PartialInvoiceForm`: pasar `effectiveBranchId`
- [x] 5.5 `RegisterGlobalPaymentModal`: pasar `form.branchId || null`
- [x] 5.6 Tests RTL: picker envía `branchId` en búsqueda de timbrado, factura parcial y abono global; con `null` no envía filtro
- [x] 5.7 Mapear `CustomerNotAvailableInBranch` (400) a mensaje legible en servicios de timbrado y abono a cuenta

## 6. Guardarraíl y documentación (D6, D7, Historia 4)

- [x] 6.1 Crear `tests/unit/architecture/customer-branch-scope.test.ts` (escaneo `.customer.(findMany|count|findFirst)` y `JOIN customers`; allowlist con justificación por entrada)
- [x] 6.2 Validar cada entrada de la allowlist inicial contra el código (sólo las justificadas)
- [x] 6.3 Verificar que el test falla con un archivo de prueba temporal fuera de allowlist y luego retirarlo
- [x] 6.4 Agregar nota en `CLAUDE.md` › Branch scoping sobre el helper obligatorio y el guardarraíl

## 7. Verificación

- [x] 7.1 Suite unitaria en verde (583 suites, 4493 tests; con `nvm use` y variables ficticias). Los tests de `tests/integration` requieren BD real y no se corrieron
- [x] 7.2 `npm run lint` sin warnings en archivos tocados y `tsc --noEmit` limpio. `npm run build` bloqueado por entorno: `@vercel/schedules` está en package.json pero no instalado en el node_modules del checkout principal (ajeno a este change)
- [x] 7.3 Verificado en dev (`qzzjpyepggwautckqeex`) con usuario no-bypass ZARIOZ: UI (Playwright) estado de cuenta lista 3 de 3 clientes propios y el desglose por URL de cliente ajeno muestra "Cliente no encontrado"; API: ledger ajeno 404, deuda ajena 404, abono ajeno 400 `CustomerNotAvailableInBranch` sin consumir folio RB, timbrado con receptor ajeno 400. Picker de timbrado con admin cubierto sólo por RTL (el rol de prueba no tiene permisos de facturación)
- [x] 7.4 `openspec validate enforce-customer-branch-visibility --strict` en verde
