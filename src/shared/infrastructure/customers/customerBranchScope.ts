import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Única fuente de la regla "cliente visible en sucursal": un cliente es visible
 * para una sucursal sólo si tiene membresía en `customer_branches`.
 *
 * Sin `branchId` (bypass `branches:access_all` sin sucursal elegida) no filtra.
 * Todo `prisma.customer.findMany/count/findFirst` del backend debe componer este
 * where (guardarraíl: tests/unit/architecture/customer-branch-scope.test.ts).
 */
export function customerInBranchWhere(branchId?: string | null): Prisma.CustomerWhereInput {
  return branchId ? { branches: { some: { branchId } } } : {};
}

/** true si el cliente tiene membresía en la sucursal. */
export async function isCustomerInBranch(db: Db, customerId: string, branchId: string): Promise<boolean> {
  const count = await db.customerBranch.count({ where: { customerId, branchId } });
  return count > 0;
}
