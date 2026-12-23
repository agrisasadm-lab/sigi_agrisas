import { customerInBranchWhere, isCustomerInBranch } from "@/shared/infrastructure/customers/customerBranchScope";

describe("customerInBranchWhere", () => {
  it("no filtra sin sucursal", () => {
    expect(customerInBranchWhere()).toEqual({});
    expect(customerInBranchWhere(undefined)).toEqual({});
    expect(customerInBranchWhere(null)).toEqual({});
  });

  it("filtra por membresía con sucursal", () => {
    expect(customerInBranchWhere("b1")).toEqual({ branches: { some: { branchId: "b1" } } });
  });
});

describe("isCustomerInBranch", () => {
  const dbWith = (count: number) =>
    ({ customerBranch: { count: jest.fn().mockResolvedValue(count) } }) as never;

  it("true cuando existe la membresía", async () => {
    const db = dbWith(1);
    await expect(isCustomerInBranch(db, "c1", "b1")).resolves.toBe(true);
    expect((db as never as { customerBranch: { count: jest.Mock } }).customerBranch.count).toHaveBeenCalledWith({
      where: { customerId: "c1", branchId: "b1" },
    });
  });

  it("false cuando no existe", async () => {
    await expect(isCustomerInBranch(dbWith(0), "c1", "b1")).resolves.toBe(false);
  });
});
