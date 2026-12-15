/**
 * @jest-environment jsdom
 */
import "fake-indexeddb/auto";
import { resetOfflineDbForTests } from "../../../../../app/_lib/offline/db";
import { resetConnectivityForTests } from "../../../../../app/_lib/offline/connectivity";

jest.mock("../../../../../app/_lib/authFetch", () => {
  const actual = jest.requireActual("../../../../../app/_lib/authFetch");
  return { ...actual, authFetch: jest.fn() };
});

import { authFetch, NetworkError } from "../../../../../app/_lib/authFetch";
import {
  refreshCatalogCache,
  getCatalogStalenessMs,
  searchProductsFromCache,
  getProductPricesFromCache,
  getProductDosificationsFromCache,
  getPaymentMethodsFromCache,
  getFoliosFromCache,
  searchCustomersFromCache,
} from "../../../../../app/_lib/offline/catalogCache";
import { resolveBranchScope, fixWorkingBranch } from "../../../../../app/_lib/offline/branchScope";
import { enqueueSale } from "../../../../../app/_lib/offline/outbox";

const mockAuthFetch = authFetch as jest.MockedFunction<typeof authFetch>;

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 500,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

function mockCatalogEndpoints() {
  mockAuthFetch.mockImplementation(async (input: string) => {
    const url = typeof input === "string" ? input : String(input);
    if (url.includes("/admin/products?")) {
      return jsonResponse({
        items: [
          {
            id: "p1",
            code: "P1",
            name: "Producto 1",
            ivaRate: 0.16,
            iepsRate: null,
            isActive: true,
            departmentId: "d1",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            stock: 42,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 100,
      });
    }
    if (url.includes("/catalog-pricing")) {
      return jsonResponse({
        prices: [
          { id: "pp1", productId: "p1", name: "Menudeo", price: 100, minQuantity: 1, discountPct: 0, isDefault: true },
          { id: "pp-x", productId: "fuera-de-catalogo", name: "Menudeo", price: 1, minQuantity: 1, discountPct: 0, isDefault: true },
        ],
        dosifications: [
          { id: "d-x", productId: "fuera-de-catalogo", name: "Mitad", numParts: 2, isActive: true, computedUnitPrice: 1, requiresDefaultPrice: false },
        ],
      });
    }
    if (url.includes("/payment-methods")) {
      return jsonResponse({ items: [{ id: "pm1", code: "EFECTIVO", name: "Efectivo", isActive: true, isCredit: false }] });
    }
    if (url.includes("/folios")) {
      return jsonResponse({ items: [{ id: "f1", code: "TK", name: "Ticket", prefix: "TK-", currentNumber: 10, isActive: true }] });
    }
    if (url.includes("/customers")) {
      return jsonResponse({
        items: [{ id: "c1", code: "C1", name: "Cliente 1", rfc: "XAXX010101000", currentBalance: 0, isActive: true }],
        total: 1,
        page: 1,
        pageSize: 100,
      });
    }
    throw new Error(`unexpected URL in test: ${url}`);
  });
}

async function resetAll() {
  await resetOfflineDbForTests();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase("agrisas-offline");
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
  resetConnectivityForTests(true);
  mockAuthFetch.mockReset();
}

beforeEach(async () => {
  await resetAll();
});

describe("catalogCache — pull inicial", () => {
  it("puebla productos/precios/dosificaciones/métodos de pago/folios/clientes para la sucursal", async () => {
    mockCatalogEndpoints();
    await refreshCatalogCache("b1");

    const products = await searchProductsFromCache("b1", undefined);
    expect(products).toHaveLength(1);
    expect(products[0].code).toBe("P1");
    expect(products[0].stock).toBe(42);

    expect(await getProductPricesFromCache("p1")).toHaveLength(1);
    expect(await getProductDosificationsFromCache("p1")).toHaveLength(0);
    expect(await getPaymentMethodsFromCache("b1")).toHaveLength(1);
    expect(await getFoliosFromCache("b1")).toHaveLength(1);
    expect(await searchCustomersFromCache("b1", undefined)).toHaveLength(1);


    const customersCall = mockAuthFetch.mock.calls.find(([url]) => String(url).includes("/customers"));
    expect(String(customersCall?.[0])).toContain("branchId=b1");
  });

  it("actualiza catalogSyncedAt tras un pull exitoso", async () => {
    mockCatalogEndpoints();
    expect(await getCatalogStalenessMs()).toBeNull();
    await refreshCatalogCache("b1");
    expect(await getCatalogStalenessMs()).not.toBeNull();
  });

  it("propaga NetworkError si se cae la conexión a mitad del pull, sin tocar el cache previo", async () => {
    mockCatalogEndpoints();
    await refreshCatalogCache("b1");

    mockAuthFetch.mockRejectedValueOnce(new NetworkError());
    await expect(refreshCatalogCache("b1")).rejects.toThrow(NetworkError);

    // El cache previo (del pull exitoso anterior) sigue disponible.
    expect(await searchProductsFromCache("b1", undefined)).toHaveLength(1);
  });

  it("no intenta refrescar si isOnline()===false", async () => {
    resetConnectivityForTests(false);
    await expect(refreshCatalogCache("b1")).rejects.toThrow(NetworkError);
    expect(mockAuthFetch).not.toHaveBeenCalled();
  });

  it("un refresh de la MISMA sucursal purga precios cuyo id ya no viene en la respuesta fresca", async () => {
    // Reproduce el caso real: un precio migra server-side de bucket global a otra
    // sucursal (separate-branch-pricing) y su id deja de aparecer en la respuesta
    // de /branches/b1/catalog-pricing — el registro viejo no debe sobrevivir en cache como
    // fantasma (mismo ownerBranchId, id obsoleto).
    mockAuthFetch.mockImplementation(async (input: string) => {
      const url = typeof input === "string" ? input : String(input);
      if (url.includes("/admin/products?")) {
        return jsonResponse({
          items: [{ id: "p1", code: "P1", name: "Producto 1", ivaRate: 0.16, iepsRate: null, isActive: true, departmentId: "d1", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", stock: 42 }],
          total: 1, page: 1, pageSize: 100,
        });
      }
      if (url.includes("/catalog-pricing")) {
        return jsonResponse({ prices: [{ id: "pp1", productId: "p1", name: "Menudeo", price: 100, minQuantity: 1, discountPct: 0, isDefault: true }], dosifications: [] });
      }
      if (url.includes("/payment-methods")) return jsonResponse({ items: [] });
      if (url.includes("/folios")) return jsonResponse({ items: [] });
      if (url.includes("/customers")) return jsonResponse({ items: [], total: 0, page: 1, pageSize: 100 });
      throw new Error(`unexpected URL in test: ${url}`);
    });
    await refreshCatalogCache("b1");
    expect((await getProductPricesFromCache("p1", "b1")).map((p) => p.id)).toEqual(["pp1"]);

    mockAuthFetch.mockImplementation(async (input: string) => {
      const url = typeof input === "string" ? input : String(input);
      if (url.includes("/admin/products?")) {
        return jsonResponse({
          items: [{ id: "p1", code: "P1", name: "Producto 1", ivaRate: 0.16, iepsRate: null, isActive: true, departmentId: "d1", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", stock: 42 }],
          total: 1, page: 1, pageSize: 100,
        });
      }
      if (url.includes("/catalog-pricing")) {
        return jsonResponse({ prices: [{ id: "pp2", productId: "p1", name: "Menudeo", price: 100, minQuantity: 1, discountPct: 0, isDefault: true }], dosifications: [] });
      }
      if (url.includes("/payment-methods")) return jsonResponse({ items: [] });
      if (url.includes("/folios")) return jsonResponse({ items: [] });
      if (url.includes("/customers")) return jsonResponse({ items: [], total: 0, page: 1, pageSize: 100 });
      throw new Error(`unexpected URL in test: ${url}`);
    });
    await refreshCatalogCache("b1");
    expect((await getProductPricesFromCache("p1", "b1")).map((p) => p.id)).toEqual(["pp2"]);
  });
});

describe("catalogCache — pricing en una sola petición", () => {
  const urls = () => mockAuthFetch.mock.calls.map(([url]) => String(url));

  it("pide el pricing de la sucursal una vez y nunca por producto", async () => {
    mockCatalogEndpoints();
    await refreshCatalogCache("b1");

    expect(urls().filter((u) => u.includes("/catalog-pricing"))).toEqual(["/api/v1/admin/branches/b1/catalog-pricing"]);
    expect(urls().filter((u) => /\/products\/[^?]+\/(prices|dosifications)/.test(u))).toEqual([]);
  });

  it("descarta precios y dosificaciones de productos fuera del catálogo", async () => {
    mockCatalogEndpoints();
    await refreshCatalogCache("b1");

    expect(await getProductPricesFromCache("fuera-de-catalogo")).toEqual([]);
    expect(await getProductDosificationsFromCache("fuera-de-catalogo")).toEqual([]);
  });

  it("dos disparos simultáneos comparten una sola sincronización", async () => {
    mockCatalogEndpoints();
    await Promise.all([refreshCatalogCache("b1"), refreshCatalogCache("b1")]);

    expect(urls().filter((u) => u.includes("/catalog-pricing"))).toHaveLength(1);
  });

  it("tras terminar, un nuevo disparo vuelve a sincronizar", async () => {
    mockCatalogEndpoints();
    await refreshCatalogCache("b1");
    await refreshCatalogCache("b1");

    expect(urls().filter((u) => u.includes("/catalog-pricing"))).toHaveLength(2);
  });

  it("si falla el pricing, el cache previo y catalogSyncedAt no cambian", async () => {
    mockCatalogEndpoints();
    await refreshCatalogCache("b1");
    const before = await getCatalogStalenessMs();
    const ok = mockAuthFetch.getMockImplementation()!;
    mockAuthFetch.mockImplementation(async (input: string, init?: RequestInit) =>
      String(input).includes("/catalog-pricing") ? jsonResponse({}, false) : ok(input, init)
    );

    await expect(refreshCatalogCache("b1")).rejects.toThrow(NetworkError);

    expect(await getProductPricesFromCache("p1")).toHaveLength(1);
    expect(await getCatalogStalenessMs()).toBeGreaterThanOrEqual(before!);
  });
});

describe("catalogCache — dosificaciones reemplazadas en cada sync", () => {
  it("una dosificación que el server ya no devuelve desaparece de la caché", async () => {
    mockCatalogEndpoints();
    const ok = mockAuthFetch.getMockImplementation()!;
    const pricingWith = (id: string) =>
      mockAuthFetch.mockImplementation(async (input: string, init?: RequestInit) =>
        String(input).includes("/catalog-pricing")
          ? jsonResponse({
              prices: [],
              dosifications: [
                { id, productId: "p1", name: id, numParts: 2, isActive: true, computedUnitPrice: 1, requiresDefaultPrice: false },
              ],
            })
          : ok(input, init)
      );

    pricingWith("d-vieja");
    await refreshCatalogCache("b1");
    pricingWith("d-nueva");
    await refreshCatalogCache("b1");

    expect((await getProductDosificationsFromCache("p1")).map((d) => d.id)).toEqual(["d-nueva"]);
  });
});

describe("catalogCache — productos inactivados o desasignados se purgan en el sync", () => {
  it("un producto que el server ya no devuelve para la sucursal desaparece de la búsqueda offline", async () => {
    mockCatalogEndpoints();
    const ok = mockAuthFetch.getMockImplementation()!;
    const product = (id: string) => ({
      id, code: id.toUpperCase(), name: `Producto ${id}`, ivaRate: 0.16, iepsRate: null, isActive: true,
      departmentId: "d1", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", stock: 1,
    });
    const productsWith = (ids: string[]) =>
      mockAuthFetch.mockImplementation(async (input: string, init?: RequestInit) =>
        String(input).includes("/admin/products?")
          ? jsonResponse({ items: ids.map(product), total: ids.length, page: 1, pageSize: 100 })
          : ok(input, init)
      );

    productsWith(["p1", "p2"]);
    await refreshCatalogCache("b1");
    expect((await searchProductsFromCache("b1", undefined)).map((p) => p.id).sort()).toEqual(["p1", "p2"]);

    productsWith(["p1"]); // p2 inactivado/desasignado en la sucursal
    await refreshCatalogCache("b1");
    expect((await searchProductsFromCache("b1", undefined)).map((p) => p.id)).toEqual(["p1"]);
  });
});

describe("catalogCache — la purga solo ocurre tras una paginación completa", () => {
  const product = (id: string) => ({
    id, code: id.toUpperCase(), name: `Producto ${id}`, ivaRate: 0.16, iepsRate: null, isActive: true,
    departmentId: "d1", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", stock: 1,
  });

  function withProducts() {
    mockCatalogEndpoints();
    const ok = mockAuthFetch.getMockImplementation()!;
    return (impl: (url: string) => Response | null) =>
      mockAuthFetch.mockImplementation(async (input: string, init?: RequestInit) => impl(String(input)) ?? ok(input, init));
  }

  it("una página vacía a mitad de la paginación (total mayor que lo recibido) falla y NO borra el caché", async () => {
    const setup = withProducts();
    setup((url) => url.includes("/admin/products?")
      ? jsonResponse({ items: [product("p1"), product("p2")], total: 2, page: 1, pageSize: 100 })
      : null);
    await refreshCatalogCache("b1");
    expect((await searchProductsFromCache("b1", undefined)).map((p) => p.id).sort()).toEqual(["p1", "p2"]);

    // El server dice que hay 2, pero la página llega vacía (respuesta defectuosa): incompleto.
    setup((url) => url.includes("/admin/products?")
      ? jsonResponse({ items: [], total: 2, page: 1, pageSize: 100 })
      : null);
    await expect(refreshCatalogCache("b1")).rejects.toThrow(NetworkError);

    expect((await searchProductsFromCache("b1", undefined)).map((p) => p.id).sort()).toEqual(["p1", "p2"]);
  });

  it("una sucursal sin productos asignados (total 0) sí vacía el caché: es un estado legítimo", async () => {
    const setup = withProducts();
    setup((url) => url.includes("/admin/products?")
      ? jsonResponse({ items: [product("p1")], total: 1, page: 1, pageSize: 100 })
      : null);
    await refreshCatalogCache("b1");
    expect(await searchProductsFromCache("b1", undefined)).toHaveLength(1);

    setup((url) => url.includes("/admin/products?")
      ? jsonResponse({ items: [], total: 0, page: 1, pageSize: 100 })
      : null);
    await refreshCatalogCache("b1");
    expect(await searchProductsFromCache("b1", undefined)).toHaveLength(0);
  });
});

describe("catalogCache — búsqueda offline con filtro", () => {
  it("filtra por código o nombre, sin distinguir mayúsculas", async () => {
    mockCatalogEndpoints();
    await refreshCatalogCache("b1");

    expect(await searchProductsFromCache("b1", "p1")).toHaveLength(1);
    expect(await searchProductsFromCache("b1", "producto")).toHaveLength(1);
    expect(await searchProductsFromCache("b1", "inexistente")).toHaveLength(0);
  });
});

describe("branchScope — purga al cambiar de sucursal (guard de ownerBranchId)", () => {
  it("cachear sucursal A, cambiar sesión a sucursal B purga los datos de A", async () => {
    mockCatalogEndpoints();
    const first = await resolveBranchScope("branchA", false);
    expect(first.ownerBranchId).toBe("branchA");
    await refreshCatalogCache("branchA");
    expect(await searchProductsFromCache("branchA", undefined)).toHaveLength(1);

    const second = await resolveBranchScope("branchB", false);
    expect(second.ownerBranchId).toBe("branchB");
    expect(second.blockedByPendingOutbox).toBe(false);
    expect(await searchProductsFromCache("branchA", undefined)).toHaveLength(0);
  });

  it("bloquea la purga si la sucursal anterior tiene outbox pendiente", async () => {
    await resolveBranchScope("branchA", false);
    await enqueueSale({ ownerBranchId: "branchA", payload: {}, localTotal: 100 });

    const resolution = await resolveBranchScope("branchB", false);
    expect(resolution.blockedByPendingOutbox).toBe(true);
    expect(resolution.ownerBranchId).toBe("branchA");
  });

  it("usuario bypass sin sucursal fijada: offline deshabilitado", async () => {
    const resolution = await resolveBranchScope(null, true);
    expect(resolution.offlineEnabled).toBe(false);
  });

  it("usuario bypass fija sucursal de trabajo: offline queda habilitado para esa sucursal", async () => {
    await fixWorkingBranch("branchC");
    const resolution = await resolveBranchScope(null, true);
    expect(resolution.offlineEnabled).toBe(true);
    expect(resolution.ownerBranchId).toBe("branchC");
  });
});
