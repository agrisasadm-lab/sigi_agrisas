# Spec: products-api

## Purpose

Define the Products API: CRUD endpoints for the product catalog (SKUs), sub-resource management for prices and dosifications, and the domain service for computing dosification unit prices.

---
## Requirements
### Requirement: List products
The system SHALL expose `GET /api/v1/admin/products` that returns a paginated list of products. Requires the `products:read` permission. Query parameters control the result set: `page` (default 1), `pageSize` (default 20, max 100), `includeInactive` (default `false`), `search` (optional, min 2 chars when present; matches `name` OR `code` via `OR ILIKE '%search%'`), `departmentId` (optional UUID filter), `branchId` (optional UUID). Response: `{ items: ProductDto[], total: number, page: number, pageSize: number }`. Each `ProductDto` includes `id`, `code`, `name`, `unit` (clave SAT `c_ClaveUnidad`), `unitDescription` (string or `null` — human-readable description resolved against the SAT unit-of-measure catalog; `null` if `unit` does not match any catalog entry), `satProductCode` (string or `null`), `departmentId`, `departmentName` (joined), `ivaRate` (decimal 0–1 or `null`), `iepsRate` (decimal 0–1 or `null`), `imageUrl` (string or `null`), `isTaxable` (boolean), `isActive`, `createdAt`, `updatedAt`, and `stock: number | null`. Results ordered by `createdAt DESC`.

**`stock` field**: when the request includes `branchId`, the system SHALL join `branch_inventory` filtered by `(branch_id = branchId, product_id = product.id)` (unique pair) and set `stock = branch_inventory.quantity` for that product, or `stock = null` if no `branch_inventory` row exists for that pair. When the request omits `branchId`, `stock` is always `null` (no branch context to resolve stock against). This does NOT require the `inventory:read` permission — `products:read` alone is sufficient, since it is the same list endpoint, only enriched with an extra field.

**Branch scope mode (`inventory-api` — Configurable inventory scope mode)**: the endpoint only applies branch-scope filtering (and only resolves/enforces a caller's own branch) when the request **explicitly includes `branchId`** in the query string. When `branchId` is present AND the deployment's inventory scope mode is `branch`, the endpoint additionally SHALL filter the result set — not just the `stock` field — to only products that have a `branch_inventory` row for that `branchId` (a row with `quantity = 0` still counts as present; the row represents assignment, not just quantity). The `total` count SHALL reflect this filter. The explicit `branchId` is resolved server-side per branch scoping (`rbac` — `branches:access_all` bypass semantics): a caller without the bypass permission passing a `branchId` MUST match their own `x-user-branch-id` (mismatch → 403); a caller with the bypass may pass any `branchId`. **When `branchId` is omitted, the result set is NEVER filtered by branch — regardless of the inventory scope mode, and regardless of whether the caller has `branches:access_all` or an assigned branch at all.** When the scope mode is `general` (the default), an explicit `branchId` continues to affect ONLY the `stock` field, exactly as before this change — the result set is never filtered by branch in `general` mode even with an explicit `branchId`.

#### Scenario: Admin lists active products
- **WHEN** an authenticated user with `products:read` sends `GET /api/v1/admin/products`
- **THEN** the system returns HTTP 200 with active products only, includes `departmentName` joined from the `departments` table, and each item includes `imageUrl` (string URL or `null`) and `isTaxable: boolean`

#### Scenario: Search by code and name
- **WHEN** the request includes `?search=ARROZ`
- **THEN** the response includes any product whose `name` or `code` contains `ARROZ` case-insensitively

#### Scenario: Filter by department
- **WHEN** the request includes `?departmentId=<uuid>`
- **THEN** the response includes only products whose `department_id` matches

#### Scenario: Search shorter than 2 chars rejected
- **WHEN** the request includes `?search=a`
- **THEN** the system returns HTTP 400

#### Scenario: pageSize exceeds max
- **WHEN** the request includes `?pageSize=200`
- **THEN** the system returns HTTP 400

#### Scenario: Forbidden without permission
- **WHEN** an authenticated user without `products:read` calls the endpoint
- **THEN** the system returns HTTP 403 `{"error": "Forbidden", "required": "products:read"}`

#### Scenario: branchId present returns stock per product (general mode)
- **WHEN** the inventory scope mode is `general` (default) and an authenticated user with `products:read` sends `GET /api/v1/admin/products?branchId=<B1>` and product `P1` has a `branch_inventory` row for `(B1, P1)` with `quantity=42`
- **THEN** the response item for `P1` includes `stock: 42`, and every other active product is still present in the list

#### Scenario: branchId present but no inventory row for product (general mode)
- **WHEN** the inventory scope mode is `general` and the request includes `?branchId=<B1>` and product `P2` has no `branch_inventory` row for `(B1, P2)`
- **THEN** the response item for `P2` is still present and includes `stock: null`

#### Scenario: branchId omitted — stock always null
- **WHEN** the request omits `branchId`
- **THEN** every item in the response includes `stock: null`, regardless of any existing `branch_inventory` data

#### Scenario: Invalid branchId format rejected
- **WHEN** the request includes `?branchId=not-a-uuid`
- **THEN** the system returns HTTP 400

#### Scenario: Product with valid SAT code includes resolved description
- **WHEN** a listed product has `unit: "KGM"` and the SAT catalog is seeded
- **THEN** the corresponding item includes `unitDescription: "Kilogramo"`

#### Scenario: Product with legacy data includes unitDescription null
- **WHEN** a listed product has `unit` as free text not captured from the catalog (data prior to this change)
- **THEN** the corresponding item includes `unitDescription: null`

#### Scenario: Branch scope mode with explicit branchId excludes unassigned products
- **WHEN** the inventory scope mode is `branch`, the request includes `?branchId=<B1>`, and product `P2` has no `branch_inventory` row for `(B1, P2)`
- **THEN** the response does NOT include `P2`, and `total` does not count it

#### Scenario: Branch scope mode with explicit branchId includes assigned product with zero stock
- **WHEN** the inventory scope mode is `branch`, the request includes `?branchId=<B1>`, and product `P3` has a `branch_inventory` row for `(B1, P3)` with `quantity = 0`
- **THEN** the response includes `P3` with `stock: 0`

#### Scenario: Branch scope mode without branchId never filters, regardless of caller
- **WHEN** the inventory scope mode is `branch` and any authenticated user with `products:read` (with or without `branches:access_all`, with or without an assigned branch) sends `GET /api/v1/admin/products` without `branchId`
- **THEN** the system returns the unfiltered catalog — identical to `general` mode behavior — and does not require an assigned branch or `branches:access_all` to succeed

#### Scenario: Branch scope mode rejects an explicit mismatched branchId
- **WHEN** the inventory scope mode is `branch` and an operator without `branches:access_all` (assigned to `B1`) sends `GET /api/v1/admin/products?branchId=B2`
- **THEN** the system returns HTTP 403 `{ "error": "Forbidden", "required": "branches:access_all" }` — it does not silently override to `B1`

#### Scenario: Branch scope mode with explicit branchId matching own branch filters correctly
- **WHEN** the inventory scope mode is `branch` and an operator without `branches:access_all` (assigned to `B1`) sends `GET /api/v1/admin/products?branchId=B1`
- **THEN** the system filters the catalog to `B1`'s assigned products, exactly as when any other caller passes an authorized `branchId`

### Requirement: Get product detail
The system SHALL expose `GET /api/v1/admin/products/:id` that returns a single product by UUID. Requires `products:read`. Returns the entity regardless of `isActive`. The response includes `imageUrl: string | null`. Returns HTTP 404 if not found.

#### Scenario: Admin gets product
- **WHEN** the request targets a valid UUID
- **THEN** the system returns HTTP 200 with the `ProductDto` including `imageUrl`

#### Scenario: Product not found
- **WHEN** the `:id` does not match any product
- **THEN** the system returns HTTP 404 `{"error": "Product not found"}`

#### Scenario: Invalid UUID format
- **WHEN** the `:id` is not a valid UUID
- **THEN** the system returns HTTP 400

---

### Requirement: Create product
The system SHALL expose `POST /api/v1/admin/products`. Requires `products:write`. Required body fields:

- `code: string` matching `^[A-Z0-9_]{1,32}$`
- `name: string` (1–200 chars)
- `unit: string` matching `^[A-Za-z0-9]{2,3}$` (SAT unit-of-measure catalog code, `c_ClaveUnidad`; e.g. `"KGM"`, `"H87"`, `"LTR"`)
- `departmentId: string` (UUID of an existing `Department`)

Optional fields:

- `satProductCode: string | null` matching `^\d{8}$`
- `ivaRate: number | null` (decimal 0–1; e.g. `0.16` for 16% — controller accepts also `16` and normalizes to `0.16`)
- `iepsRate: number | null` (same semantics as `ivaRate`)
- `acquisitionPrice: number | null` (decimal ≥ 0, precio de adquisición/costo del producto; default `null`)
- `imageUrl: string | null` (URL https válida, ≤2048 chars; default `null`)
- `isActive: boolean` (default `true`)
- `isTaxable: boolean` (default `false`)

The controller SHALL trim and uppercase `code` before persisting. The controller SHALL validate `isTaxable` as a boolean (non-boolean value → HTTP 400). The controller SHALL validate `unit` against the SAT unit-of-measure code format — this is a format check only (no FK to the catalog table), consistent with `satProductCode`: a full catalog re-seed cannot orphan an existing product's `unit`. Returns HTTP 201 with the new `ProductDto` including `isTaxable` and `acquisitionPrice`, plus `autoAssignedBranchIds: string[]` (see auto-assignment below). Duplicate `code` returns HTTP 409. `departmentId` not found returns HTTP 400 (or 422 — implementer's choice, must be documented). When `imageUrl` is provided in `POST` it MUST be a URL pointing to the configured Supabase Storage public bucket (`product-images`); URLs from other origins SHALL be rejected with HTTP 400. The body does NOT accept a `branchId` field — branch assignment on creation, when it happens, is always resolved server-side (see below), never client-supplied.

**Auto-assignment to all active branches (`inventory-api` — Configurable inventory scope mode)**: when the deployment's inventory scope mode is `branch`, the system SHALL, on successful product creation, attempt to create a `branch_inventory` row with `quantity = 0` for EVERY branch with `isActive = true` — regardless of the caller's own branch assignment or whether the caller has `branches:access_all`. Each assignment attempt is independent and best-effort: a failure to create a `branch_inventory` row for one branch SHALL NOT fail the product creation, SHALL NOT prevent attempts for other branches, SHALL NOT be surfaced as an error to the caller, and SHALL only be logged server-side. The response's `autoAssignedBranchIds` lists the IDs of every active branch the system attempted to assign to, regardless of whether each underlying insert succeeded, in no particular order. When the scope mode is `general`, or there are no active branches, `autoAssignedBranchIds` is always `[]` and no `branch_inventory` row is created by this endpoint. Branches with `isActive = false` are never included.

#### Scenario: Minimal creation
- **WHEN** the body is `{ "code": "ARROZ_001", "name": "Arroz", "unit": "KGM", "departmentId": "<uuid>" }` with an existing department
- **THEN** the system returns HTTP 201 with `satProductCode`, `ivaRate`, `iepsRate`, `acquisitionPrice`, `imageUrl` all `null` and `isActive: true`

#### Scenario: Minimal creation defaults isTaxable to false
- **WHEN** the body omits `isTaxable`
- **THEN** the system persists `is_taxable = false` and returns `isTaxable: false` in HTTP 201

#### Scenario: Explicit isTaxable true
- **WHEN** the body includes `isTaxable: true`
- **THEN** the system persists `is_taxable = true` and returns `isTaxable: true` in HTTP 201

#### Scenario: Non-boolean isTaxable rejected
- **WHEN** the body includes `isTaxable: "yes"`
- **THEN** the system returns HTTP 400

#### Scenario: Full fiscal creation
- **WHEN** the body includes valid `satProductCode`, `ivaRate: 16`, `iepsRate: 0`
- **THEN** the system persists `iva_rate = 0.16` and `ieps_rate = 0` and returns the product in HTTP 201

#### Scenario: Creation with acquisitionPrice
- **WHEN** the body includes `acquisitionPrice: 45.5`
- **THEN** the system persists `acquisition_price = 45.5000` and returns it in HTTP 201

#### Scenario: Negative acquisitionPrice rejected
- **WHEN** the body includes `acquisitionPrice: -1`
- **THEN** the system returns HTTP 400

#### Scenario: Duplicate code
- **WHEN** the body contains a `code` already in use
- **THEN** the system returns HTTP 409 `{"error": "Product code already in use"}`

#### Scenario: Department not found
- **WHEN** the body's `departmentId` does not match any active department
- **THEN** the system returns HTTP 400 with an error indicating the department is missing

#### Scenario: Invalid satProductCode
- **WHEN** the body contains `satProductCode: "ABC123"` (not 8 digits)
- **THEN** the system returns HTTP 400

#### Scenario: Invalid unit format rejected
- **WHEN** the body contains `unit: "kilogramos"` (free text, does not match the SAT unit code format)
- **THEN** the system returns HTTP 400

#### Scenario: imageUrl from foreign origin rejected
- **WHEN** the body contains `imageUrl: "https://evil.example.com/x.jpg"` (not the configured Supabase Storage bucket)
- **THEN** the system returns HTTP 400 `{"error": "Invalid image URL"}`

#### Scenario: Forbidden
- **WHEN** an authenticated user without `products:write` calls the endpoint
- **THEN** the system returns HTTP 403

#### Scenario: Admin (branches:access_all) auto-assigns to every active branch
- **WHEN** the inventory scope mode is `branch` and an authenticated user with `branches:access_all` creates a product successfully, and branches `B1` and `B2` are active
- **THEN** the system creates a `branch_inventory` row with `quantity: 0` for `(B1, the new product)` and `(B2, the new product)`, and the response includes `autoAssignedBranchIds: ["B1", "B2"]` (order not significant)

#### Scenario: Operator without branches:access_all also auto-assigns to every active branch
- **WHEN** the inventory scope mode is `branch` and an authenticated user without `branches:access_all`, assigned to branch `B1`, creates a product successfully, and branch `B2` is also active
- **THEN** the system creates a `branch_inventory` row for both `(B1, the new product)` and `(B2, the new product)` — not only for the caller's own branch — and the response includes `autoAssignedBranchIds` containing both IDs

#### Scenario: Inactive branches are never auto-assigned
- **WHEN** the inventory scope mode is `branch`, a product is created successfully, and branch `B3` has `isActive: false`
- **THEN** the system does NOT create a `branch_inventory` row for `B3`, and `B3` is absent from `autoAssignedBranchIds`

#### Scenario: General mode never auto-assigns
- **WHEN** the inventory scope mode is `general` and any authenticated user creates a product successfully
- **THEN** the system does NOT create any `branch_inventory` row, and the response includes `autoAssignedBranchIds: []`

#### Scenario: No active branches
- **WHEN** the inventory scope mode is `branch` and a product is created successfully but no branch has `isActive: true`
- **THEN** the system does NOT create any `branch_inventory` row, the response includes `autoAssignedBranchIds: []`, and HTTP 201 is still returned

#### Scenario: Auto-assignment failure for one branch does not fail product creation or other branches
- **WHEN** the inventory scope mode is `branch`, there are 2 or more active branches, and the underlying `branch_inventory` insert fails unexpectedly for one of them
- **THEN** the system still returns HTTP 201 with the created product, `autoAssignedBranchIds` lists every active branch the system attempted (including the one that failed), and the failure is only logged server-side — never surfaced as an error to the caller

---

### Requirement: Update product
The system SHALL expose `PATCH /api/v1/admin/products/:id`. Requires `products:write`. The body MAY include any of `name`, `unit`, `satProductCode`, `departmentId`, `ivaRate`, `iepsRate`, `acquisitionPrice`, `imageUrl`, `isActive`, `isTaxable`. The field `code` MUST NOT be updatable; if present it SHALL be ignored silently. `unit`, when present, MUST match the SAT unit code format `^[A-Za-z0-9]{2,3}$` (same rule as creation). `isTaxable` MAY be included and SHALL be validated as boolean. `acquisitionPrice`, when present, MUST be a number ≥ 0 or `null`. Body MUST contain at least one updatable field, else HTTP 400. Optional fields set to `null` clear the value. Setting `imageUrl: null` clears the persisted URL but does NOT delete the underlying object in Supabase Storage (use `DELETE /products/:id/image` for that). Setting `imageUrl` to a non-bucket URL SHALL return HTTP 400. Returns HTTP 200 with updated `ProductDto` including `isTaxable` and `acquisitionPrice`.

#### Scenario: Update name and tax
- **WHEN** the body is `{ "name": "Arroz Integral", "ivaRate": 0 }`
- **THEN** the system returns HTTP 200 with the updated entity

#### Scenario: Toggle isTaxable to true
- **WHEN** the body includes `isTaxable: true` on an existing product with `isTaxable: false`
- **THEN** the system returns HTTP 200 with `isTaxable: true`

#### Scenario: Toggle isTaxable to false
- **WHEN** the body includes `isTaxable: false` on an existing product with `isTaxable: true`
- **THEN** the system returns HTTP 200 with `isTaxable: false`

#### Scenario: Clear optional field
- **WHEN** the body is `{ "satProductCode": null }`
- **THEN** the system stores `null` in `sat_product_code` and returns HTTP 200

#### Scenario: Update acquisitionPrice
- **WHEN** the body is `{ "acquisitionPrice": 52.3 }` on an existing product
- **THEN** the system stores `acquisition_price = 52.3000` and returns HTTP 200 with the updated value

#### Scenario: Clear acquisitionPrice
- **WHEN** the body is `{ "acquisitionPrice": null }`
- **THEN** the system stores `null` in `acquisition_price` and returns HTTP 200

#### Scenario: Clear imageUrl preserves storage object
- **WHEN** the body is `{ "imageUrl": null }`
- **THEN** the system stores `null` in `image_url`, returns HTTP 200, and does NOT delete the object from Supabase Storage

#### Scenario: Change department
- **WHEN** the body is `{ "departmentId": "<new-uuid>" }` referring to an existing active department
- **THEN** the system updates the FK and returns HTTP 200

#### Scenario: Empty body
- **WHEN** the body is `{}` or only contains `code`
- **THEN** the system returns HTTP 400

#### Scenario: Product not found
- **WHEN** the `:id` does not match any product
- **THEN** the system returns HTTP 404

### Requirement: Soft delete product
The system SHALL expose `DELETE /api/v1/admin/products/:id` that marks the product as `isActive=false` without removing the row. Requires `products:write`. Returns HTTP 204. Sub-resources (`product_prices`, `product_dosifications`, `branch_inventory`) are NOT cascade-removed by the soft delete (they remain accessible for historical reference).

#### Scenario: Soft delete success
- **WHEN** the request targets an active product
- **THEN** the system returns HTTP 204 and the entity has `is_active = false`

#### Scenario: Reactivate via update
- **WHEN** an admin sends `PATCH /api/v1/admin/products/:id` with `{"isActive": true}` to a previously soft-deleted product
- **THEN** the system returns HTTP 200 with `isActive: true`

#### Scenario: Product not found
- **WHEN** the `:id` does not match any product
- **THEN** the system returns HTTP 404

---

### Requirement: List product prices
El sistema SHALL exponer `GET /api/v1/admin/products/:id/prices`. Requiere `products:read`. Acepta querystring **obligatorio** `branchId` (UUID de una sucursal existente): ausente → HTTP 400 `{"error":"branchId is required"}`; formato inválido → HTTP 400; sucursal inexistente → HTTP 404 `{"error":"Branch not found"}`.

Cada `ProductPrice` pertenece a exactamente una sucursal: `branchId` es `string` obligatorio (nunca `null`). No existe un "precio base global" ni un bucket sin sucursal — cada fila es propia de la sucursal que la creó, sin herencia entre sucursales. Cada `ProductPriceDto` incluye `id`, `productId`, `branchId`, `name`, `price`, `minQuantity`, `discountPct` (o `null`), `isDefault`, `createdAt`, `updatedAt`. **No incluye** el campo `isOverride` (removido junto con el concepto de bucket global).

La respuesta retorna únicamente los precios cuya `branchId` coincide exactamente con el `branchId` solicitado, ordenados por prioridad de negocio: primero el `isDefault=true`, luego los que matchean `subdis` (case-insensitive) en el nombre, luego `distri`, luego el resto por `name ASC`.

#### Scenario: List prices
- **WHEN** an authorized user gets prices for an existing product and branch
- **THEN** the response includes all prices belonging to that exact branch, default first

#### Scenario: Orden de prioridad para descuentos por volumen
- **WHEN** un producto tiene, para la sucursal solicitada, precios "Precio Publico" (`isDefault=true`), "Precio Subdis 10%", "Precio Distri 15%" y "Precio 4"
- **THEN** el orden de la respuesta es exactamente: Precio Publico, Precio Subdis 10%, Precio Distri 15%, Precio 4

#### Scenario: Precios sin patrón conocido van al final por nombre
- **WHEN** un producto tiene un precio no-default, de la sucursal solicitada, cuyo `name` no matchea `subdis` ni `distri` (ej. "General")
- **THEN** ese precio aparece después de los precios "subdis"/"distri" de la misma sucursal, ordenado alfabéticamente junto a otros precios en la misma situación

#### Scenario: Product not found
- **WHEN** the URL `:id` does not match any product
- **THEN** the system returns HTTP 404

#### Scenario: branchId ausente
- **WHEN** el querystring no incluye `branchId`
- **THEN** the system returns HTTP 400 `{"error":"branchId is required"}`

#### Scenario: branchId con formato inválido
- **WHEN** `?branchId=` recibe un valor que no es UUID
- **THEN** the system returns HTTP 400

#### Scenario: branchId de sucursal inexistente
- **WHEN** `?branchId=<uuid>` no corresponde a ninguna sucursal
- **THEN** the system returns HTTP 404 `{"error":"Branch not found"}`

#### Scenario: Sucursal sin ningún precio para el producto
- **WHEN** el producto no tiene ninguna fila `ProductPrice` con `branchId` igual al solicitado (independientemente de que exista precio en otras sucursales)
- **THEN** la respuesta retorna `{ items: [] }` — no hay fallback a un precio de otra sucursal

### Requirement: Create product price
The system SHALL expose `POST /api/v1/admin/products/:id/prices`. Requires `products:write`. Required body: `branchId: string` (UUID of an active branch — **mandatory**, no longer optional/nullable), `name: string` (1–60 chars), `price: number` (>= 0, max 12 integer digits + 4 decimals). Optional: `minQuantity: number` (integer >= 1, default 1), `discountPct: number | null` (0–100), `isDefault: boolean` (default `false`). Missing `branchId` → HTTP 400 `{"error":"branchId is required"}`.

Uniqueness and default constraints are scoped per `(productId, branchId)` — there is no global bucket:
- A product may have at most ONE price with `isDefault: true` PER branch. A second default for the same `(productId, branchId)` returns HTTP 409 `{"error": "Product already has a default price"}`.
- Two prices with the same `name` for the same `(productId, branchId)` return HTTP 409. The same `name` MAY be reused across different branches (e.g. "Precio Publico" exists independently for branch A and branch B).

**Branch scoping**: a caller without `branches:access_all` MUST pass `branchId === x-user-branch-id`; mismatch returns HTTP 403 `{"error": "Forbidden", "required": "branches:access_all"}`. A non-existent or inactive `branchId` returns HTTP 400.

#### Scenario: Create non-default price
- **WHEN** the body is `{ "branchId": "<B>", "name": "Mayoreo", "price": 10.50, "minQuantity": 10 }`
- **THEN** the system returns HTTP 201

#### Scenario: Create first default price
- **WHEN** the body is `{ "branchId": "<B>", "name": "Menudeo", "price": 12.00, "isDefault": true }` and no default exists for that branch
- **THEN** the system returns HTTP 201

#### Scenario: Reject second default price
- **WHEN** the product already has a default price for branch `B` and the body sets `{ "branchId": "<B>", "isDefault": true, ... }`
- **THEN** the system returns HTTP 409

#### Scenario: Duplicate price name within the same branch
- **WHEN** a price named "Menudeo" already exists for the product in branch `B`, and the body creates another "Menudeo" for the same branch `B`
- **THEN** the system returns HTTP 409

#### Scenario: Same price name reused across different branches is allowed
- **WHEN** branch `A` already has a "Precio Publico" price for the product, and the body creates "Precio Publico" for branch `B`
- **THEN** the system returns HTTP 201 — uniqueness is scoped per branch, not global

#### Scenario: Invalid price
- **WHEN** the body contains `price: -5`
- **THEN** the system returns HTTP 400

#### Scenario: branchId ausente
- **WHEN** el body no incluye `branchId`
- **THEN** the system returns HTTP 400 `{"error":"branchId is required"}`

#### Scenario: Operador crea precio fuera de su sucursal
- **WHEN** un `operator` con `x-user-branch-id: B1` (sin `branches:access_all`) envía `{ "branchId": "B2", "name": "Precio Publico", "price": 500 }`
- **THEN** the system returns HTTP 403 `{"error": "Forbidden", "required": "branches:access_all"}`

#### Scenario: Operador crea precio de su propia sucursal
- **WHEN** un `operator` con `x-user-branch-id: B1` envía `{ "branchId": "B1", "name": "Precio Publico", "price": 500 }`
- **THEN** the system returns HTTP 201

#### Scenario: branchId de sucursal inactiva o inexistente
- **WHEN** el body incluye `branchId` que no corresponde a una sucursal activa
- **THEN** the system returns HTTP 400

---

### Requirement: Update product price
The system SHALL expose `PATCH /api/v1/admin/products/:id/prices/:priceId`. Requires `products:write`. Body MAY include `name`, `price`, `minQuantity`, `discountPct`, `isDefault`. At least one field required. Toggling `isDefault: true` SHALL automatically unset `isDefault` on the prior default price of the SAME `(productId, branchId)` (atomic, scoped to that price's own branch) — it SHALL NOT affect the default of any other branch.

`branchId` is **immutable** after creation and is NOT accepted in the request body at all — if included, it is silently ignored by the schema (unknown field).

#### Scenario: Update price value
- **WHEN** the body is `{ "price": 13.50 }`
- **THEN** the system returns HTTP 200 with the new value

#### Scenario: Promote to default
- **WHEN** the body is `{ "isDefault": true }` for a non-default price and another price is currently default for the SAME branch
- **THEN** the system atomically sets the new price as default and unsets the previous default; returns HTTP 200

#### Scenario: Promoting a price to default only affects its own branch
- **WHEN** a branch A price with `isDefault: false` is PATCHed to `{ "isDefault": true }`, and branch B currently has its own default price for the same product
- **THEN** branch A's price becomes default; branch B's default is unchanged

#### Scenario: Price not found
- **WHEN** `:priceId` does not exist
- **THEN** the system returns HTTP 404

#### Scenario: branchId in body is ignored
- **WHEN** the body includes `{ "price": 15.00, "branchId": "<other-branch>" }` on an existing price for branch A
- **THEN** the system returns HTTP 200, updates `price`, and the row's `branchId` remains A

---

### Requirement: Delete product price
The system SHALL expose `DELETE /api/v1/admin/products/:id/prices/:priceId`. Requires `products:write`. Returns HTTP 204. **Hard delete** — the row is removed permanently. Deleting the default price leaves the product without a default; the next `POST /prices` may set a new default.

#### Scenario: Delete price success
- **WHEN** an authorized user deletes an existing price
- **THEN** the system returns HTTP 204 and the row is removed

#### Scenario: Price not found
- **WHEN** `:priceId` does not exist
- **THEN** the system returns HTTP 404

---

### Requirement: List product dosifications with computed unit price
The system SHALL expose `GET /api/v1/admin/products/:id/dosifications`. Requires `products:read`. El querystring `branchId` (UUID) es obligatorio, con las mismas reglas de validación y branch scoping que `GET /prices`: ausente → HTTP 400 `{"error":"branchId is required"}`, formato inválido → HTTP 400, sucursal inexistente → HTTP 404 `{"error":"Branch not found"}`. Returns `{ items: ProductDosificationDto[] }`. Each `ProductDosificationDto` includes `id`, `productId`, `name`, `numParts`, `isActive`, `computedUnitPrice: number | null`, `requiresDefaultPrice: boolean`, `createdAt`, `updatedAt`.

The `computedUnitPrice` is computed by the domain service `DosificationPriceCalculator` using the product's default price **de la sucursal solicitada** (`is_default = true AND branch_id = <branchId>`) as `basePrice`, and the surcharge percentage currently configured in `settings-api` (`GET /settings/pricing` → `dosificationSurchargePct`, default `5.0` when unconfigured). Formula: `basePrice / numParts * (1 + dosificationSurchargePct / 100)`. Si la sucursal no tiene precio default para ese producto, `computedUnitPrice` es `null` y `requiresDefaultPrice` es `true` — no se usa el precio de otra sucursal como sustituto.

#### Scenario: With default price
- **WHEN** el producto tiene un precio default de `100.00` en la sucursal solicitada, una dosificación con `numParts=10`, y no existe fila de `pricing_settings`
- **THEN** la respuesta incluye esa dosificación con `computedUnitPrice ≈ 10.50` (100 / 10 * 1.05) y `requiresDefaultPrice: false`

#### Scenario: With a configured surcharge
- **WHEN** un admin configuró `dosificationSurchargePct = 8` vía `PATCH /settings/pricing`, y el producto tiene precio default `100.00` en la sucursal solicitada con una dosificación de `numParts=10`
- **THEN** la respuesta incluye `computedUnitPrice ≈ 10.80` (100 / 10 * 1.08)

#### Scenario: Without default price
- **WHEN** el producto no tiene precio `is_default = true` en la sucursal solicitada
- **THEN** la respuesta incluye cada dosificación con `computedUnitPrice: null` y `requiresDefaultPrice: true`

#### Scenario: El precio default de otra sucursal no se usa
- **WHEN** el producto tiene default `100.00` en Matriz y ninguno en ZARIOZ, y se pide `?branchId=<ZARIOZ>`
- **THEN** `computedUnitPrice` es `null` y `requiresDefaultPrice` es `true`

#### Scenario: Inactive dosifications included by default
- **WHEN** el producto tiene dosificaciones con `is_active = false`
- **THEN** la respuesta las incluye (sin filtrado en el endpoint de lista; la UI filtra según necesite)

---

### Requirement: Create product dosification
The system SHALL expose `POST /api/v1/admin/products/:id/dosifications`. Requires `products:write`. Required body: `name: string` (1–60 chars), `numParts: number` (integer >= 2). Optional: `isActive: boolean` (default `true`). Duplicate `name` for the same product returns HTTP 409.

#### Scenario: Create dosification
- **WHEN** the body is `{ "name": "Por dosis", "numParts": 50 }`
- **THEN** the system returns HTTP 201

#### Scenario: Reject numParts < 2
- **WHEN** the body is `{ "name": "X", "numParts": 1 }`
- **THEN** the system returns HTTP 400 (a dosification must split into at least 2 parts)

#### Scenario: Duplicate name
- **WHEN** the product already has a dosification with that name
- **THEN** the system returns HTTP 409

---

### Requirement: Update product dosification
The system SHALL expose `PATCH /api/v1/admin/products/:id/dosifications/:dosificationId`. Requires `products:write`. Body MAY include `name`, `numParts`, `isActive`. At least one field required.

#### Scenario: Update numParts
- **WHEN** the body is `{ "numParts": 24 }`
- **THEN** the system returns HTTP 200 with the new value; next GET shows recomputed `computedUnitPrice`

#### Scenario: Deactivate dosification
- **WHEN** the body is `{ "isActive": false }`
- **THEN** the system returns HTTP 200 with `isActive: false`

#### Scenario: Dosification not found
- **WHEN** `:dosificationId` does not exist
- **THEN** the system returns HTTP 404

---

### Requirement: Delete product dosification (soft)
The system SHALL expose `DELETE /api/v1/admin/products/:id/dosifications/:dosificationId`. Requires `products:write`. This is a **soft delete**: the row is marked `isActive = false` (the same effect as `PATCH { "isActive": false }`). Returns HTTP 204.

#### Scenario: Soft delete success
- **WHEN** an authorized user deletes a dosification
- **THEN** the system returns HTTP 204 and the row has `is_active = false`

#### Scenario: Reactivate via update
- **WHEN** an admin sends `PATCH /dosifications/:id` with `{"isActive": true}` later
- **THEN** the dosification is active again

---

### Requirement: Upload product image
The system SHALL expose `POST /api/v1/admin/products/:id/image` that receives a multipart request with field `file: File` and stores the image in Supabase Storage bucket `product-images`. Requires `products:write`.

Validation rules:
- MIME type MUST be one of: `image/jpeg`, `image/png`, `image/webp`. Otherwise HTTP 400 `{"error": "Invalid image format"}`.
- File size MUST be ≤ 2 MB (2 * 1024 * 1024 bytes). Otherwise HTTP 413 `{"error": "Image too large", "maxBytes": 2097152}`.
- Multipart body MUST contain exactly one `file` field. Otherwise HTTP 400.

Side effects:
- Upload object with key `products/{productId}/{newUuid}.{ext}` to bucket `product-images`.
- If the product already had `image_url` from this bucket, the previous object SHALL be deleted from Storage after the new one is persisted (best-effort; failure to delete the old object is logged but does not fail the request).
- Persist new public URL in `products.image_url`.

Returns HTTP 200 with `{ imageUrl: string }` (the new public URL).

Returns HTTP 404 if `:id` does not match any product. Returns HTTP 403 if user lacks `products:write`.

#### Scenario: Successful upload
- **WHEN** an authenticated user with `products:write` posts multipart with a 500 KB `image/png`
- **THEN** the system returns HTTP 200 with `{ imageUrl: "https://<supabase>/storage/v1/object/public/product-images/products/<id>/<uuid>.png" }` and `products.image_url` is updated

#### Scenario: Invalid MIME
- **WHEN** the uploaded file has MIME `application/pdf`
- **THEN** the system returns HTTP 400 `{"error": "Invalid image format"}`

#### Scenario: File too large
- **WHEN** the uploaded file is 3 MB
- **THEN** the system returns HTTP 413 `{"error": "Image too large", "maxBytes": 2097152}`

#### Scenario: Re-upload deletes previous object
- **WHEN** the product already has `image_url` pointing to a prior object in the bucket and a new valid upload arrives
- **THEN** the system uploads the new object, persists the new URL, and deletes the prior object from Storage (best-effort)

#### Scenario: Product not found
- **WHEN** the `:id` does not match any product
- **THEN** the system returns HTTP 404

#### Scenario: Forbidden
- **WHEN** the user lacks `products:write`
- **THEN** the system returns HTTP 403

---

### Requirement: Delete product image
The system SHALL expose `DELETE /api/v1/admin/products/:id/image` that removes the persisted image. Requires `products:write`. If `products.image_url` is non-null and points to the configured bucket, the underlying Storage object SHALL be deleted. Then `image_url` is set to `null` and the system returns HTTP 204.

If `products.image_url` is already `null`, returns HTTP 204 (idempotent).

#### Scenario: Delete existing image
- **WHEN** the product has a non-null `image_url`
- **THEN** the system deletes the Storage object, sets `image_url = null`, and returns HTTP 204

#### Scenario: Delete is idempotent
- **WHEN** the product already has `image_url = null`
- **THEN** the system returns HTTP 204 without contacting Storage

#### Scenario: Forbidden
- **WHEN** the user lacks `products:write`
- **THEN** the system returns HTTP 403

#### Scenario: Product not found
- **WHEN** the `:id` does not match any product
- **THEN** the system returns HTTP 404

---

### Requirement: Product image storage configuration
The Supabase project SHALL host a bucket named `product-images` configured as: SELECT (read) public; INSERT/UPDATE/DELETE restricted to the `service_role`. The backend SHALL read `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from environment; the service role key MUST NOT be exposed to the browser. The `ProductImageStorage` adapter SHALL be the single integration point with Supabase Storage (`@supabase/supabase-js` server client).

#### Scenario: Service role key only on server
- **WHEN** the frontend bundle is inspected
- **THEN** `SUPABASE_SERVICE_ROLE_KEY` SHALL NOT appear anywhere in the client bundle

#### Scenario: Bucket policy enforces public read
- **WHEN** an unauthenticated `GET` is made to the public URL of any uploaded image
- **THEN** the request succeeds with HTTP 200 (public read)

#### Scenario: Bucket policy rejects anonymous writes
- **WHEN** an unauthenticated `POST` attempts to upload to the bucket
- **THEN** Supabase rejects the request (only `service_role` may write)

---

### Requirement: Dosification price calculator (domain service)
The system SHALL provide a pure domain service `DosificationPriceCalculator` with a single static method `computeUnitPrice(basePrice: number, numParts: number, surchargePct: number): number` that returns `(basePrice / numParts) * (1 + surchargePct / 100)`. The surcharge percentage is NOT a hardcoded constant — the caller resolves it from the current `pricing_settings` configuration (default `5.0`) and passes it explicitly. The method SHALL throw if `numParts < 1`. The service SHALL have no I/O dependencies (no DB, no HTTP) — resolving the configured percentage happens in the caller, not inside this pure function.

#### Scenario: Standard calculation
- **WHEN** `computeUnitPrice(100, 10, 5)` is invoked
- **THEN** the result is `10.5` (within floating-point precision)

#### Scenario: Standard calculation with a custom surcharge
- **WHEN** `computeUnitPrice(100, 10, 7)` is invoked
- **THEN** the result is `10.7` (within floating-point precision) — the same numeric behavior as the old fixed-7% formula, now parameterized

#### Scenario: With decimals
- **WHEN** `computeUnitPrice(99.99, 7, 5)` is invoked
- **THEN** the result is approximately `14.9985` (`99.99 / 7 * 1.05`)

#### Scenario: Zero base price
- **WHEN** `computeUnitPrice(0, 10, 5)` is invoked
- **THEN** the result is `0`

#### Scenario: Reject invalid numParts
- **WHEN** `computeUnitPrice(100, 0, 5)` or `computeUnitPrice(100, -1, 5)` is invoked
- **THEN** the method throws an Error

#### Scenario: Domain purity
- **WHEN** unit tests are run against the calculator
- **THEN** no Prisma, no fetch, no environment access is required

### Requirement: ProductDto includes providerName
The `ProductDto` (list and detail) SHALL include `providerName: string | null` derived from the join `products → departments → providers`. When the department has no provider, `providerName` is `null`. The list response SHALL also include `providerId: string | null` as a flat field.

#### Scenario: List products includes providerName
- **WHEN** GET /api/v1/admin/products returns items
- **THEN** each item includes `providerName: string | null` and `providerId: string | null`

#### Scenario: Detail includes providerName
- **WHEN** GET /api/v1/admin/products/:id is called
- **THEN** response includes `providerName` from the department's provider

---

### Requirement: Filter products by provider
`GET /api/v1/admin/products` SHALL accept an optional query parameter `providerId: string (UUID)`. When provided, only products whose department has `provider_id = providerId` are returned. Combined with existing filters (`departmentId`, `search`, pagination).

#### Scenario: Filter by provider
- **WHEN** request includes `?providerId=<uuid>`
- **THEN** response contains only products whose department belongs to that provider

`GET /api/v1/admin/products` SHALL accept an optional query parameter `satProductCode: string (exact, 8 digits)`. When provided, only products whose `satProductCode` equals the value are returned (exact match, not partial). This is used by the purchases UI to auto-match invoice line items to products by SAT code. Combined with existing filters (`search`, `departmentId`, `providerId`, pagination).

#### Scenario: Filter by satProductCode
- **WHEN** request includes `?satProductCode=01010101`
- **THEN** response contains only products with `satProductCode === "01010101"`
- **AND** an invalid value (not 8 digits) SHALL return HTTP 400

#### Scenario: Combined filter providerId + departmentId
- **WHEN** request includes both `?providerId=<uuid>&departmentId=<uuid>`
- **THEN** both filters are applied (AND condition); if the department doesn't belong to that provider, result is empty

---

### Requirement: Taxable flag drives total calculation
The system SHALL propagate `isTaxable` from the product catalog through `PosLookupService` to `SaleTotalsCalculator` and `QuoteTotalsCalculator`. When a line item has `isTaxable = false`, the calculators SHALL use `effectiveIvaRate = 0` and `effectiveIepsRate = 0` regardless of the stored `ivaRate`/`iepsRate` on the product price.

#### Scenario: Non-taxable product generates zero tax in sale totals
- **WHEN** a sale line item references a product with `isTaxable = false` and `ivaRate = 0.16`
- **THEN** `lineIva = 0` and `lineIeps = 0` for that line

#### Scenario: Taxable product generates tax normally
- **WHEN** a sale line item references a product with `isTaxable = true` and `ivaRate = 0.16`
- **THEN** `lineIva = round(lineSubtotal * 0.16, 4)`

---

### Requirement: Product taxRateId field
The `ProductDto` SHALL include `taxRateId: string | null` and, in the detail endpoint (`GET /products/:id`), an embedded `taxRate: { id, code, name, rate } | null`. The list endpoint SHALL include `taxRateId` and `taxRateCode: string | null` as flat fields (no full object, to avoid N+1).

`POST /admin/products` and `PATCH /admin/products/:id` SHALL accept `taxRateId: string (UUID) | null`. If `taxRateId` is provided and non-null, the referenced tax rate MUST exist and be active; otherwise 400 `{"error":"Tax rate not found or inactive"}`. Setting `taxRateId: null` disassociates the product from any tax rate.

#### Scenario: Create product with tax rate
- **WHEN** POST body includes `taxRateId: "<uuid of IVA_16>"`
- **THEN** product is created with `taxRateId` set and detail response includes `taxRate: { id, code: "IVA_16", name: "IVA 16%", rate: 0.16 }`

#### Scenario: Create product with invalid taxRateId
- **WHEN** POST body includes `taxRateId: "<non-existent uuid>"`
- **THEN** system returns HTTP 400 `{"error":"Tax rate not found or inactive"}`

#### Scenario: PATCH to remove tax rate
- **WHEN** PATCH body is `{ "taxRateId": null }`
- **THEN** product's `taxRateId` is set to null; detail response has `taxRate: null`

#### Scenario: List products includes taxRateId and taxRateCode
- **WHEN** GET /admin/products returns list
- **THEN** each item includes `taxRateId: string | null` and `taxRateCode: string | null`

### Requirement: Branch catalog pricing in a single response
The system SHALL expose `GET /api/v1/admin/branches/{id}/catalog-pricing`, requiring `products:read`, returning `{ "prices": ProductPriceDto[], "dosifications": ProductDosificationDto[] }`: every price of that branch and every product dosification, with `computedUnitPrice` derived from the branch default price and the current dosification surcharge, identical to the per-product endpoints. The handler SHALL validate the UUID, then enforce branch scope, then run the use case.

#### Scenario: Output matches the per-product endpoints
- **WHEN** a caller requests the branch pricing
- **THEN** for any product, its prices and dosifications equal those returned by the per-product `prices` and `dosifications` endpoints for the same `branchId`

#### Scenario: Product without a default price in the branch
- **WHEN** a dosification belongs to a product with no default price in that branch
- **THEN** it is returned with `computedUnitPrice: null` and `requiresDefaultPrice: true`

#### Scenario: Invalid id
- **WHEN** `{id}` is not a UUID
- **THEN** the response is 400

#### Scenario: Foreign branch without bypass
- **WHEN** the caller lacks `branches:access_all` and `{id}` differs from their branch
- **THEN** the response is 403

#### Scenario: Missing permission
- **WHEN** the caller lacks `products:read`
- **THEN** the response is 403

#### Scenario: Unknown branch
- **WHEN** `{id}` is a UUID that matches no branch and the caller passes branch scope
- **THEN** the response is 404

### Requirement: Listado de productos por sucursal filtra por asignación activa en ambos modos
Cuando `GET /api/v1/admin/products` recibe `branchId` válido (tras `resolveScopedBranchId`), SHALL devolver únicamente productos con fila en `branch_inventory` para esa sucursal y, salvo `includeInactive=true`, con `branch_inventory.is_active=true` y `products.is_active=true` (con `includeInactive=true` se incluyen también los productos inactivos globalmente y las filas inactivas de la sucursal, para vistas de gestión; la asignación sigue siendo obligatoria), sin depender de `INVENTORY_SCOPE_MODE`. `stock` SHALL corresponder a esa sucursal. Sin `branchId`, el listado SHALL permanecer global y sin cambios.

#### Scenario: Producto no asignado no aparece
- **WHEN** se consulta `?branchId=<Huajuapan>` y el producto solo está asignado a Sarios, en modo `general` o `branch`
- **THEN** no aparece en `items` ni en `total`

#### Scenario: Producto inactivo en la sucursal no aparece
- **WHEN** la fila de Huajuapan tiene `is_active=false`
- **THEN** no aparece en el listado de Huajuapan y sí en el de Sarios si allí está activo

#### Scenario: Sin sucursal el listado es global
- **WHEN** un admin consulta sin `branchId`
- **THEN** el comportamiento no cambia

#### Scenario: Sucursal ajena rechazada
- **WHEN** un usuario sin `branches:access_all` envía otro `branchId`
- **THEN** responde 403; un `branchId` no UUID responde 400 antes del scope

### Requirement: Auto-asignación de productos nuevos en ambos modos
Al crear un producto, el sistema SHALL intentar crear `branch_inventory` (`quantity=0`, `is_active=true`) para toda sucursal con `isActive=true` en ambos modos, con la misma semántica best-effort existente.

#### Scenario: Producto nuevo visible en todas las sucursales activas
- **WHEN** se crea un producto en modo `general`
- **THEN** se asigna a todas las sucursales activas y aparece en sus catálogos
