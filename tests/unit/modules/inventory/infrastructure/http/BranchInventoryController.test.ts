import { NextRequest } from "next/server";
import { rbacContainer } from "@/modules/rbac/infrastructure/di/container";
import { BranchInventoryController } from "@/modules/inventory/infrastructure/http/BranchInventoryController";
import { InMemoryBranchInventoryRepository } from "@/modules/inventory/infrastructure/repositories/InMemoryBranchInventoryRepository";
import { InMemoryInventoryLotRepository } from "@/modules/inventory/infrastructure/repositories/InMemoryInventoryLotRepository";
import { InMemoryBranchRepository } from "@/modules/branches/infrastructure/repositories/InMemoryBranchRepository";
import { InMemoryProductRepository } from "@/modules/products/infrastructure/repositories/InMemoryProductRepository";
import { ListBranchInventoryUseCase } from "@/modules/inventory/application/use-cases/ListBranchInventoryUseCase";
import { GetBranchInventoryItemUseCase } from "@/modules/inventory/application/use-cases/GetBranchInventoryItemUseCase";
import { CreateBranchInventoryItemUseCase } from "@/modules/inventory/application/use-cases/CreateBranchInventoryItemUseCase";
import { UpdateBranchInventoryItemUseCase } from "@/modules/inventory/application/use-cases/UpdateBranchInventoryItemUseCase";
import { AdjustStockUseCase } from "@/modules/inventory/application/use-cases/AdjustStockUseCase";
import { DeleteBranchInventoryItemUseCase } from "@/modules/inventory/application/use-cases/DeleteBranchInventoryItemUseCase";

const BRANCH_ID = "11111111-1111-1111-1111-111111111111";
const PRODUCT_ID = "22222222-2222-2222-2222-222222222222";

function buildController() {
  const repo = new InMemoryBranchInventoryRepository();
  repo.reset();
  const branchRepo = new InMemoryBranchRepository();
  const productRepo = new InMemoryProductRepository();
  productRepo.reset();
  const lotRepo = new InMemoryInventoryLotRepository();
  return new BranchInventoryController(
    new ListBranchInventoryUseCase(repo, branchRepo, lotRepo),
    new GetBranchInventoryItemUseCase(repo, lotRepo),
    new CreateBranchInventoryItemUseCase(repo, branchRepo, productRepo),
    new UpdateBranchInventoryItemUseCase(repo),
    new AdjustStockUseCase(repo),
    new DeleteBranchInventoryItemUseCase(repo)
  );
}

function makeReq(url: string, body: unknown) {
  return new NextRequest(url, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

describe("BranchInventoryController — Zod validation", () => {
  it("rejects a negative quantity on create", async () => {
    const res = await buildController().create(
      makeReq("http://localhost/inv", { productId: PRODUCT_ID, quantity: -5 }),
      BRANCH_ID
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/quantity/i);
  });

  it("rejects a non-numeric delta on adjust", async () => {
    const res = await buildController().adjust(
      makeReq("http://localhost/inv/adjust", { delta: "lots" }),
      BRANCH_ID,
      PRODUCT_ID
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/delta/i);
  });

  it("rejects a non-UUID branchId", async () => {
    const res = await buildController().create(
      makeReq("http://localhost/inv", { productId: PRODUCT_ID }),
      "not-a-uuid"
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/branch/i);
  });

  it("rejects an empty update body", async () => {
    const res = await buildController().update(
      makeReq("http://localhost/inv", {}),
      BRANCH_ID,
      PRODUCT_ID
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/at least one field/i);
  });
});

describe("BranchInventoryController — isActive / status validation", () => {
  it("rejects a non-boolean isActive on update (400 before scope)", async () => {
    const res = await buildController().update(
      makeReq("http://localhost/inv", { isActive: "no" }),
      BRANCH_ID,
      PRODUCT_ID
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/isActive/i);
  });

  it("rejects an update with no fields (isActive undefined)", async () => {
    const res = await buildController().update(makeReq("http://localhost/inv", {}), BRANCH_ID, PRODUCT_ID);
    expect(res.status).toBe(400);
  });

  it("rejects an invalid status filter on list", async () => {
    const authz = { userCan: jest.fn().mockResolvedValue(true) };
    const req = new NextRequest(`http://localhost/inv?status=bogus`, {
      method: "GET",
      headers: { "x-user-id": "u1", "x-user-branch-id": BRANCH_ID },
    });
    const ctrl = buildController() as unknown as { list: (r: NextRequest, b: string) => Promise<Response> };
    jest.spyOn(rbacContainer.authorizationService, "userCan").mockImplementation(authz.userCan);
    const res = await ctrl.list(req, BRANCH_ID);
    expect(res.status).toBe(400);
  });
});
