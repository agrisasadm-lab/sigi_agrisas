import { InMemoryPaymentRepository } from "@/modules/payments/infrastructure/repositories/InMemoryPaymentRepository";
import { RegisterAccountPaymentUseCase } from "@/modules/payments/application/use-cases/RegisterAccountPaymentUseCase";
import { GetCustomerAccountDebtUseCase } from "@/modules/payments/application/use-cases/GetCustomerAccountDebtUseCase";
import { CustomerNotAvailableInBranchError } from "@/modules/payments/domain/errors/CustomerNotAvailableInBranchError";
import { CustomerNotFoundError } from "@/modules/customers/domain/errors/CustomerNotFoundError";

const ZARIOZ = "branch-zarioz";
const PRADERA = "branch-pradera";
const CUSTOMER_ID = "customer-pradera";

function makeRepo() {
  const repo = new InMemoryPaymentRepository();
  repo.seedCustomer({ id: CUSTOMER_ID, currentBalance: 500, creditLimit: 5000, branchIds: [PRADERA] });
  return repo;
}

const baseReq = {
  customerId: CUSTOMER_ID,
  paymentMethodId: "pm-recibo",
  folioId: "folio-recibo",
  amount: 100,
  notes: null,
  userId: "00000000-0000-0000-0000-000000000001",
};

describe("Abono a cuenta — membresía de cliente en la sucursal", () => {
  it("rechaza abono a cliente de otra sucursal sin modificar el saldo", async () => {
    const repo = makeRepo();
    const register = new RegisterAccountPaymentUseCase(repo);

    await expect(register.execute({ ...baseReq, branchId: ZARIOZ })).rejects.toThrow(CustomerNotAvailableInBranchError);

    const debt = await new GetCustomerAccountDebtUseCase(repo).execute({ customerId: CUSTOMER_ID, branchId: null });
    expect(debt.currentBalance).toBe("500.0000");
  });

  it("acepta el abono en la sucursal del cliente", async () => {
    const repo = makeRepo();
    const result = await new RegisterAccountPaymentUseCase(repo).execute({ ...baseReq, branchId: PRADERA });
    expect(result.dto.amount).toBe("100.0000");
  });

  it("cliente inexistente sigue siendo CustomerNotFound (no NotAvailable)", async () => {
    const register = new RegisterAccountPaymentUseCase(makeRepo());
    await expect(register.execute({ ...baseReq, customerId: "ghost", branchId: ZARIOZ })).rejects.toThrow(CustomerNotFoundError);
  });

  it("deuda de cliente de otra sucursal responde como inexistente", async () => {
    const debt = new GetCustomerAccountDebtUseCase(makeRepo());
    await expect(debt.execute({ customerId: CUSTOMER_ID, branchId: ZARIOZ })).rejects.toThrow(CustomerNotFoundError);
  });

  it("deuda en la sucursal del cliente, y bypass sin sucursal, responden", async () => {
    const debt = new GetCustomerAccountDebtUseCase(makeRepo());
    await expect(debt.execute({ customerId: CUSTOMER_ID, branchId: PRADERA })).resolves.toBeDefined();
    await expect(debt.execute({ customerId: CUSTOMER_ID, branchId: null })).resolves.toBeDefined();
  });
});
