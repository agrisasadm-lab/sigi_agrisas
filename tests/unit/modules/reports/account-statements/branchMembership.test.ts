import { PrismaClient } from "@prisma/client";
import { PrismaAccountStatementRepository } from "@/modules/reports/infrastructure/repositories/PrismaAccountStatementRepository";
import {
  InMemoryAccountStatementRepository,
  InMemoryStatementCustomer,
} from "@/modules/reports/infrastructure/repositories/InMemoryAccountStatementRepository";

const MEMBERSHIP = { branches: { some: { branchId: "zarioz" } } };

function prismaMock() {
  return {
    customer: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    customerPayment: { findFirst: jest.fn().mockResolvedValue(null) },
    sale: { groupBy: jest.fn().mockResolvedValue([]) },
  } as unknown as PrismaClient & {
    customer: { count: jest.Mock; findMany: jest.Mock; findFirst: jest.Mock };
    customerPayment: { findFirst: jest.Mock };
  };
}

const pagination = { page: 1, pageSize: 20 };

describe("PrismaAccountStatementRepository — membresía de cliente por sucursal", () => {
  it("summary filtra count y findMany por membresía cuando hay sucursal efectiva", async () => {
    const prisma = prismaMock();
    const repo = new PrismaAccountStatementRepository(prisma);

    await repo.summary({ branchId: "zarioz", search: null, onlyWithBalance: false, from: null, to: null }, pagination);

    expect(prisma.customer.count.mock.calls[0][0].where).toMatchObject(MEMBERSHIP);
    expect(prisma.customer.findMany.mock.calls[0][0].where).toMatchObject(MEMBERSHIP);
  });

  it("summary sin sucursal (bypass sin filtro) no agrega membresía", async () => {
    const prisma = prismaMock();
    const repo = new PrismaAccountStatementRepository(prisma);

    await repo.summary({ branchId: null, search: null, onlyWithBalance: false, from: null, to: null }, pagination);

    expect(prisma.customer.count.mock.calls[0][0].where).not.toHaveProperty("branches");
  });

  it("ledger de cliente sin membresía devuelve null (404)", async () => {
    const prisma = prismaMock();
    const repo = new PrismaAccountStatementRepository(prisma);

    const data = await repo.ledger("c-pradera", { branchId: "zarioz", from: null, to: null } as never);

    expect(data).toBeNull();
    expect(prisma.customer.findFirst.mock.calls[0][0].where).toMatchObject({ id: "c-pradera", ...MEMBERSHIP });
  });

  it("anticipoReceipt exige membresía del cliente además de la sucursal del pago", async () => {
    const prisma = prismaMock();
    const repo = new PrismaAccountStatementRepository(prisma);

    const data = await repo.anticipoReceipt("c-pradera", "p1", "zarioz");

    expect(data).toBeNull();
    expect(prisma.customerPayment.findFirst.mock.calls[0][0].where).toMatchObject({
      customerId: "c-pradera",
      branchId: "zarioz",
      customer: MEMBERSHIP,
    });
  });
});

describe("InMemoryAccountStatementRepository — membresía", () => {
  const customers: InMemoryStatementCustomer[] = [
    { id: "c1", code: "C1", name: "Solo ZARIOZ", currentBalance: 0, creditLimit: null, branchIds: ["zarioz"] },
    { id: "c2", code: "C2", name: "Solo PRADERA", currentBalance: 0, creditLimit: null, branchIds: ["pradera"] },
    { id: "c3", code: "C3", name: "Ambas", currentBalance: 0, creditLimit: null, branchIds: ["zarioz", "pradera"] },
  ];
  const repo = new InMemoryAccountStatementRepository(customers, []);
  const f = (branchId: string | null) => ({ branchId, search: null, onlyWithBalance: false, from: null, to: null });

  it("no-bypass: sólo clientes de su sucursal; multi-sucursal visible en ambas", async () => {
    const zarioz = await repo.summary(f("zarioz"), pagination);
    expect(zarioz.items.map((i) => i.customerId).sort()).toEqual(["c1", "c3"]);
    expect(zarioz.total).toBe(2);
    const pradera = await repo.summary(f("pradera"), pagination);
    expect(pradera.items.map((i) => i.customerId).sort()).toEqual(["c2", "c3"]);
  });

  it("bypass sin filtro ve todos", async () => {
    expect((await repo.summary(f(null), pagination)).total).toBe(3);
  });

  it("ledger de cliente ajeno es null; propio responde", async () => {
    const lf = { branchId: "zarioz", from: null, to: null } as never;
    expect(await repo.ledger("c2", lf)).toBeNull();
    expect(await repo.ledger("c1", lf)).not.toBeNull();
  });
});
