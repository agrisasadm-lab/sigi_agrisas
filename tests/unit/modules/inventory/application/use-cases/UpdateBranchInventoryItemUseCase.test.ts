import { UpdateBranchInventoryItemUseCase } from "@/modules/inventory/application/use-cases/UpdateBranchInventoryItemUseCase";
import { InMemoryBranchInventoryRepository } from "@/modules/inventory/infrastructure/repositories/InMemoryBranchInventoryRepository";
import { BranchInventoryRecordNotFoundError } from "@/modules/inventory/domain/errors/BranchInventoryRecordNotFoundError";

const BRANCH_ID = "11111111-1111-1111-1111-111111111111";
const PRODUCT_ID = "22222222-2222-2222-2222-222222222222";

describe("UpdateBranchInventoryItemUseCase", () => {
  let repo: InMemoryBranchInventoryRepository;
  let useCase: UpdateBranchInventoryItemUseCase;

  beforeEach(async () => {
    repo = new InMemoryBranchInventoryRepository();
    repo.reset();
    useCase = new UpdateBranchInventoryItemUseCase(repo);
    await repo.create({ branchId: BRANCH_ID, productId: PRODUCT_ID, quantity: 10, reorderPoint: 5 });
  });

  it("sets quantity absolutely (not as a delta)", async () => {
    const result = await useCase.execute(BRANCH_ID, PRODUCT_ID, { quantity: 100 });
    expect(result.quantity).toBe(100);
  });

  it("updates reorderPoint without touching quantity", async () => {
    const result = await useCase.execute(BRANCH_ID, PRODUCT_ID, { reorderPoint: 20 });
    expect(result.reorderPoint).toBe(20);
    expect(result.quantity).toBe(10);
  });

  it("throws BranchInventoryRecordNotFoundError when no record exists", async () => {
    await expect(
      useCase.execute("99999999-9999-9999-9999-999999999999", PRODUCT_ID, { quantity: 1 })
    ).rejects.toThrow(BranchInventoryRecordNotFoundError);
  });

  it("defaults isActive to true on a new row", async () => {
    const view = await repo.findByBranchAndProduct(BRANCH_ID, PRODUCT_ID);
    expect(view?.inventory.isActive).toBe(true);
  });

  it("sets isActive=false only on the targeted branch row, keeping stock", async () => {
    const OTHER_BRANCH = "33333333-3333-3333-3333-333333333333";
    await repo.create({ branchId: OTHER_BRANCH, productId: PRODUCT_ID, quantity: 7 });

    const result = await useCase.execute(BRANCH_ID, PRODUCT_ID, { isActive: false });

    expect(result.isActive).toBe(false);
    expect(result.quantity).toBe(10);
    expect(result.reorderPoint).toBe(5);
    const other = await repo.findByBranchAndProduct(OTHER_BRANCH, PRODUCT_ID);
    expect(other?.inventory.isActive).toBe(true);
    expect(other?.inventory.quantity).toBe(7);
  });

  it("reactivating keeps quantity and reorderPoint", async () => {
    await useCase.execute(BRANCH_ID, PRODUCT_ID, { isActive: false });
    const result = await useCase.execute(BRANCH_ID, PRODUCT_ID, { isActive: true });
    expect(result.isActive).toBe(true);
    expect(result.quantity).toBe(10);
    expect(result.reorderPoint).toBe(5);
  });
});
