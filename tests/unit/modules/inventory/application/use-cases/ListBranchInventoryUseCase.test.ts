import { ListBranchInventoryUseCase } from "@/modules/inventory/application/use-cases/ListBranchInventoryUseCase";
import { InMemoryBranchInventoryRepository } from "@/modules/inventory/infrastructure/repositories/InMemoryBranchInventoryRepository";
import { InMemoryInventoryLotRepository } from "@/modules/inventory/infrastructure/repositories/InMemoryInventoryLotRepository";
import { InMemoryBranchRepository } from "@/modules/branches/infrastructure/repositories/InMemoryBranchRepository";
import { InventoryBranchNotFoundError } from "@/modules/inventory/domain/errors/InventoryBranchNotFoundError";

describe("ListBranchInventoryUseCase", () => {
  let repo: InMemoryBranchInventoryRepository;
  let branchRepo: InMemoryBranchRepository;
  let lotRepo: InMemoryInventoryLotRepository;
  let useCase: ListBranchInventoryUseCase;
  let branchId: string;

  beforeEach(async () => {
    repo = new InMemoryBranchInventoryRepository();
    repo.reset();
    branchRepo = new InMemoryBranchRepository();
    lotRepo = new InMemoryInventoryLotRepository();
    useCase = new ListBranchInventoryUseCase(repo, branchRepo, lotRepo);
    const branch = await branchRepo.create({ code: "SUC1", name: "Sucursal Centro" });
    branchId = branch.id;

    repo.setProductInfo("prod-arroz", "ARROZ_001", "Arroz");
    repo.setProductInfo("prod-frijol", "FRIJOL_001", "Frijol");
    await repo.create({ branchId, productId: "prod-arroz", quantity: 5, reorderPoint: 10 });
    await repo.create({ branchId, productId: "prod-frijol", quantity: 100, reorderPoint: 10 });
  });

  it("lists inventory for the branch", async () => {
    const result = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false });
    expect(result.total).toBe(2);
  });

  it("filters records below the reorder point", async () => {
    const result = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: true });
    expect(result.total).toBe(1);
    expect(result.items[0].productCode).toBe("ARROZ_001");
  });

  it("searches by product code or name", async () => {
    const result = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false, search: "frijol" });
    expect(result.total).toBe(1);
    expect(result.items[0].productCode).toBe("FRIJOL_001");
  });

  it("paginates", async () => {
    const result = await useCase.execute({ branchId, page: 1, pageSize: 1, belowReorder: false });
    expect(result.items).toHaveLength(1);
    expect(result.total).toBe(2);
  });

  it("throws InventoryBranchNotFoundError when the branch does not exist", async () => {
    await expect(
      useCase.execute({ branchId: "nope", page: 1, pageSize: 20, belowReorder: false })
    ).rejects.toThrow(InventoryBranchNotFoundError);
  });

  it("returns null expiryStatus for products without registered lots", async () => {
    const result = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false });
    const arroz = result.items.find((i) => i.productCode === "ARROZ_001")!;
    expect(arroz.expiryStatus).toBeNull();
    expect(arroz.nearestExpirationDate).toBeNull();
  });

  it("computes expiryStatus from the registered lot", async () => {
    const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    lotRepo.seedLot({ branchId, productId: "prod-arroz", lotNumber: "L1", expirationDate: soon });

    const result = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false });
    const arroz = result.items.find((i) => i.productCode === "ARROZ_001")!;
    expect(arroz.expiryStatus).toBe("critical");
    expect(arroz.nearestExpirationLotNumber).toBe("L1");
  });

  it("uses the nearest lot when a product has multiple lots", async () => {
    const far = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000);
    const near = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    lotRepo.seedLot({ branchId, productId: "prod-arroz", lotNumber: "L-FAR", expirationDate: far });
    lotRepo.seedLot({ branchId, productId: "prod-arroz", lotNumber: "L-NEAR", expirationDate: near });

    const result = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false });
    const arroz = result.items.find((i) => i.productCode === "ARROZ_001")!;
    expect(arroz.nearestExpirationLotNumber).toBe("L-NEAR");
    expect(arroz.expiryStatus).toBe("warning");
  });

  describe("status filter and isolation", () => {
    it("exposes isActive per row and does not list other branches' products", async () => {
      const other = await branchRepo.create({ code: "SUC2", name: "Sucursal Norte" });
      repo.setProductInfo("prod-maiz", "MAIZ_001", "Maiz");
      await repo.create({ branchId: other.id, productId: "prod-maiz", quantity: 3 });

      const result = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false });
      expect(result.total).toBe(2);
      expect(result.items.every((i) => i.branchId === branchId)).toBe(true);
      expect(result.items.every((i) => i.isActive === true)).toBe(true);
    });

    it("filters by status=inactive / active / all (branch flag)", async () => {
      const arroz = (await repo.findByBranchAndProduct(branchId, "prod-arroz"))!;
      await repo.update(arroz.inventory.id, { isActive: false });

      const inactive = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false, status: "inactive" });
      expect(inactive.total).toBe(1);
      expect(inactive.items[0].productCode).toBe("ARROZ_001");

      const active = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false, status: "active" });
      expect(active.total).toBe(1);
      expect(active.items[0].productCode).toBe("FRIJOL_001");

      const all = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false, status: "all" });
      expect(all.total).toBe(2);
    });

    it("expone productIsActive=false con isActive=true cuando el producto está inactivo en catálogo", async () => {
      repo.setProductActive("prod-frijol", false);
      const result = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false, status: "inactive" });
      const frijol = result.items.find((i) => i.productCode === "FRIJOL_001")!;
      expect(frijol.isActive).toBe(true);
      expect(frijol.productIsActive).toBe(false);
      const all = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false });
      expect(all.items.find((i) => i.productCode === "ARROZ_001")!.productIsActive).toBe(true);
    });

    it("treats a globally inactive product as inactive for status filtering", async () => {
      repo.setProductActive("prod-frijol", false);
      const active = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false, status: "active" });
      expect(active.items.map((i) => i.productCode)).toEqual(["ARROZ_001"]);
    });

    it("reactivar el producto global NO reactiva la fila inactiva por sucursal (estado efectivo = global AND sucursal)", async () => {
      const arroz = (await repo.findByBranchAndProduct(branchId, "prod-arroz"))!;
      await repo.update(arroz.inventory.id, { isActive: false });

      repo.setProductActive("prod-arroz", false);
      repo.setProductActive("prod-arroz", true);

      const active = await useCase.execute({ branchId, page: 1, pageSize: 20, belowReorder: false, status: "active" });
      expect(active.items.map((i) => i.productCode)).not.toContain("ARROZ_001");
      const row = await repo.findByBranchAndProduct(branchId, "prod-arroz");
      expect(row?.inventory.isActive).toBe(false);
    });
  });
});
