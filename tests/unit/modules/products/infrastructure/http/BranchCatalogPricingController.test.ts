import { NextRequest } from "next/server";
import { BranchCatalogPricingController } from "@/modules/products/infrastructure/http/BranchCatalogPricingController";
import { ListBranchCatalogPricingUseCase } from "@/modules/products/application/use-cases/ListBranchCatalogPricingUseCase";
import { InMemoryProductPriceRepository } from "@/modules/products/infrastructure/repositories/InMemoryProductPriceRepository";
import { InMemoryProductDosificationRepository } from "@/modules/products/infrastructure/repositories/InMemoryProductDosificationRepository";
import { InMemoryBranchInventoryRepository } from "@/modules/inventory/infrastructure/repositories/InMemoryBranchInventoryRepository";
import type { PricingSettingsRepository } from "@/modules/settings/application/ports/PricingSettingsRepository";
import type { AuthorizationService } from "@/modules/rbac/application/ports/AuthorizationService";

const OWN = "22222222-2222-2222-2222-222222222222";
const OTHER = "33333333-3333-3333-3333-333333333333";
const UNKNOWN = "44444444-4444-4444-4444-444444444444";

function build(bypass = false) {
  const useCase = new ListBranchCatalogPricingUseCase(
    new InMemoryProductPriceRepository(),
    new InMemoryProductDosificationRepository(),
    { get: async () => ({ dosificationSurchargePct: 5 }) } as unknown as PricingSettingsRepository,
    { findById: async (id: string) => (id === OWN || id === OTHER ? { isActive: true } : null) },
    new InMemoryBranchInventoryRepository()
  );
  return new BranchCatalogPricingController(useCase, { userCan: async () => bypass } as unknown as AuthorizationService);
}

function req(headers: Record<string, string> = { "x-user-id": "u1", "x-user-branch-id": OWN }) {
  return new NextRequest("http://localhost/api/v1/admin/branches/x/catalog-pricing", { headers });
}

describe("BranchCatalogPricingController.get", () => {
  it("200 en la sucursal propia", async () => {
    const res = await build().get(req(), OWN);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ prices: [], dosifications: [] });
  });

  it("400 con id que no es UUID", async () => {
    expect((await build().get(req(), "abc")).status).toBe(400);
  });

  it("401 sin x-user-id", async () => {
    expect((await build().get(req({}), OWN)).status).toBe(401);
  });

  it("403 en sucursal ajena sin bypass", async () => {
    expect((await build().get(req(), OTHER)).status).toBe(403);
  });

  it("200 en sucursal ajena con bypass", async () => {
    expect((await build(true).get(req(), OTHER)).status).toBe(200);
  });

  it("404 en sucursal inexistente", async () => {
    expect((await build(true).get(req(), UNKNOWN)).status).toBe(404);
  });
});
