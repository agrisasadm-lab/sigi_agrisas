import { ListProductsUseCase } from "@/modules/products/application/use-cases/ListProductsUseCase";
import { InMemoryProductRepository } from "@/modules/products/infrastructure/repositories/InMemoryProductRepository";

const DEPT_A = "11111111-1111-1111-1111-111111111111";
const DEPT_B = "22222222-2222-2222-2222-222222222222";

describe("ListProductsUseCase", () => {
  let repo: InMemoryProductRepository;
  let useCase: ListProductsUseCase;

  beforeEach(async () => {
    repo = new InMemoryProductRepository();
    repo.reset();
    useCase = new ListProductsUseCase(repo);
    await repo.create({ code: "ARROZ_001", name: "Arroz", unit: "kg", departmentId: DEPT_A });
    await repo.create({ code: "FRIJOL_001", name: "Frijol", unit: "kg", departmentId: DEPT_A });
    await repo.create({ code: "JABON_001", name: "Jabón", unit: "pieza", departmentId: DEPT_B });
    const inactive = await repo.create({ code: "VIEJO_001", name: "Viejo", unit: "kg", departmentId: DEPT_B });
    await repo.softDelete(inactive.product.id);
  });

  it("lists only active products by default", async () => {
    const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false });
    expect(result.total).toBe(3);
    expect(result.items.every((p) => p.isActive)).toBe(true);
  });

  it("includes inactive products when includeInactive=true", async () => {
    const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: true });
    expect(result.total).toBe(4);
  });

  it("paginates", async () => {
    const result = await useCase.execute({ page: 1, pageSize: 2, includeInactive: false });
    expect(result.items).toHaveLength(2);
    expect(result.total).toBe(3);
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(2);
  });

  it("filters by departmentId", async () => {
    const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, departmentId: DEPT_B });
    expect(result.total).toBe(1);
    expect(result.items[0].code).toBe("JABON_001");
  });

  it("searches case-insensitively by name or code", async () => {
    const byName = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, search: "arroz" });
    expect(byName.items.map((p) => p.code)).toContain("ARROZ_001");

    const byCode = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, search: "frijol_0" });
    expect(byCode.items.map((p) => p.code)).toContain("FRIJOL_001");
  });

  describe("stock por sucursal", () => {
    const BRANCH_A = "33333333-3333-3333-3333-333333333333";

    it("sin branchId, stock es siempre null", async () => {
      const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false });
      expect(result.items.every((p) => p.stock === null)).toBe(true);
    });

    it("con branchId, devuelve la existencia registrada", async () => {
      const listed = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, search: "arroz" });
      const arrozId = listed.items[0].id;
      repo.setStock(BRANCH_A, arrozId, 42);

      const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, branchId: BRANCH_A, search: "arroz" });
      expect(result.items[0].stock).toBe(42);
    });

    it("con branchId pero sin registro de inventario, el producto no se lista", async () => {
      const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, branchId: BRANCH_A, search: "frijol" });
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe("aislamiento por sucursal (ambos modos, sin flag branchScoped)", () => {
    const BRANCH_A = "44444444-4444-4444-4444-444444444444";
    const BRANCH_B = "55555555-5555-5555-5555-555555555555";

    async function idOf(code: string) {
      const all = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false });
      return all.items.find((p) => p.code === code)!.id;
    }

    it("con branchId, excluye productos sin fila de inventario en la sucursal", async () => {
      repo.setStock(BRANCH_A, await idOf("ARROZ_001"), 0);

      const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, branchId: BRANCH_A });
      expect(result.total).toBe(1);
      expect(result.items[0].code).toBe("ARROZ_001");
      expect(result.items[0].stock).toBe(0);
    });

    it("producto asignado solo a otra sucursal no aparece", async () => {
      repo.setStock(BRANCH_B, await idOf("JABON_001"), 5);
      const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, branchId: BRANCH_A });
      expect(result.items.map((p) => p.code)).not.toContain("JABON_001");
    });

    it("producto inactivo en la sucursal no aparece (pero sí en la otra)", async () => {
      const arrozId = await idOf("ARROZ_001");
      repo.setStock(BRANCH_A, arrozId, 3);
      repo.setStock(BRANCH_B, arrozId, 3);
      repo.setBranchActive(BRANCH_A, arrozId, false);

      const a = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, branchId: BRANCH_A });
      const b = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false, branchId: BRANCH_B });
      expect(a.items.map((p) => p.code)).not.toContain("ARROZ_001");
      expect(b.items.map((p) => p.code)).toContain("ARROZ_001");
    });

    it("includeInactive=true incluye filas inactivas en la sucursal", async () => {
      const arrozId = await idOf("ARROZ_001");
      repo.setStock(BRANCH_A, arrozId, 3);
      repo.setBranchActive(BRANCH_A, arrozId, false);
      const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: true, branchId: BRANCH_A });
      expect(result.items.map((p) => p.code)).toContain("ARROZ_001");
    });

    it("sin branchId el listado es global", async () => {
      const result = await useCase.execute({ page: 1, pageSize: 20, includeInactive: false });
      expect(result.total).toBe(3);
    });
  });
});
