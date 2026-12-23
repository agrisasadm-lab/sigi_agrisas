import { PrismaClient } from "@prisma/client";
import { PrismaAccountStatementRepository } from "@/modules/reports/infrastructure/repositories/PrismaAccountStatementRepository";

function prismaWith(initialBalance: string, debit: string | null, credit: string | null): PrismaClient {
  return {
    customer: {
      findFirst: jest.fn().mockResolvedValue({
        id: "c1", code: "C1", name: "Cliente", currentBalance: "0", initialBalance, creditLimit: null, address: null,
      }),
    },
    sale: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { total: debit } }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    customerPayment: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: credit } }),
      findMany: jest.fn().mockResolvedValue([]),
    },
  } as unknown as PrismaClient;
}

const filters = { branchId: null, from: new Date("2026-02-01T00:00:00.000Z"), to: null };

describe("PrismaAccountStatementRepository — saldo inicial exacto", () => {
  it("un cliente saldado da 0 exacto, sin residuo de coma flotante", async () => {
    const repo = new PrismaAccountStatementRepository(prismaWith("3704.8740", "139.4210", "3844.2950"));

    const data = await repo.ledger("c1", filters);

    expect(data!.openingBalance).toBe(0);
  });

  it("suma inicial + cargos − abonos a 4 decimales", async () => {
    const repo = new PrismaAccountStatementRepository(prismaWith("0.1000", "0.2000", null));

    const data = await repo.ledger("c1", filters);

    expect(data!.openingBalance).toBe(0.3);
  });
});
