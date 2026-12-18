import { GetCashCutReportUseCase } from "@/modules/reports/application/use-cases/GetCashCutReportUseCase";
import {
  InMemoryCashCutRepository,
  InMemCutPayment,
} from "@/modules/reports/infrastructure/repositories/InMemoryCashCutRepository";

const GEN = { userId: "u1", email: "op@test.com" };
const FROM = new Date("2026-06-01T00:00:00.000Z");
const TO = new Date("2026-06-30T00:00:00.000Z");

function payment(over: Partial<InMemCutPayment> = {}): InMemCutPayment {
  return {
    paymentId: "cp1",
    saleId: "sale1",
    status: "completed",
    branchId: "b1",
    customerId: "cust1",
    customerCode: "C001",
    customerName: "Cliente Uno",
    docto: "AB-000001",
    factura: "TC-000001",
    facturaDate: new Date("2026-06-01T00:00:00.000Z"),
    amount: 116,
    paymentMethodId: "pm1",
    paymentMethodCode: "EFECTIVO",
    paymentMethodName: "Efectivo",
    reference: "efectivo",
    collectedAt: new Date("2026-06-04T10:00:00.000Z"),
    saleTaxTotal: 16,
    saleSubtotal: 100,
    saleTotal: 116,
    ...over,
  };
}

function base(payments: InMemCutPayment[]) {
  return new GetCashCutReportUseCase(new InMemoryCashCutRepository(payments));
}

const req = (over = {}) => ({
  branchId: null, customerId: null, paymentMethodId: null, from: FROM, to: TO, generatedBy: GEN, ...over,
});

describe("GetCashCutReportUseCase", () => {
  it("periodo vacío → ceros y arrays vacíos", async () => {
    const dto = await base([]).execute(req());
    expect(dto.rows).toHaveLength(0);
    expect(dto.totals.totalCollected).toBe("0.0000");
    expect(dto.totals.totalIva).toBe("0.0000");
    expect(dto.byPaymentMethod).toHaveLength(0);
  });

  it("fila con días e IVA prorrateado", async () => {
    const dto = await base([payment()]).execute(req());
    expect(dto.rows).toHaveLength(1);
    expect(dto.rows[0].days).toBe(3);
    expect(dto.rows[0].ivaAmount).toBe("16.0000");
    expect(dto.rows[0].docto).toBe("AB-000001");
    expect(dto.rows[0].factura).toBe("TC-000001");
  });

  it("abonos cancelados no cuentan", async () => {
    const dto = await base([payment({ status: "cancelled" })]).execute(req());
    expect(dto.rows).toHaveLength(0);
  });

  it("filtro por cliente acota las filas", async () => {
    const dto = await base([
      payment({ paymentId: "a", customerId: "x", amount: 100 }),
      payment({ paymentId: "b", customerId: "y", amount: 200 }),
    ]).execute(req({ customerId: "x" }));
    expect(dto.rows).toHaveLength(1);
    expect(dto.totals.totalCollected).toBe("100.0000");
  });

  it("byPaymentMethod/totalCollected (agregados en SQL) equivalen a sumar las filas en JS", async () => {
    const dto = await base([
      payment({ paymentId: "a", paymentMethodId: "pm1", paymentMethodCode: "EFECTIVO", paymentMethodName: "Efectivo", amount: 100, saleTaxTotal: 13.79, saleSubtotal: 86.21, saleTotal: 100 }),
      payment({ paymentId: "b", paymentMethodId: "pm1", paymentMethodCode: "EFECTIVO", paymentMethodName: "Efectivo", amount: 50, saleTaxTotal: 6.9, saleSubtotal: 43.1, saleTotal: 50 }),
      payment({ paymentId: "c", paymentMethodId: "pm2", paymentMethodCode: "TARJETA", paymentMethodName: "Tarjeta", amount: 300, saleTaxTotal: 41.38, saleSubtotal: 258.62, saleTotal: 300 }),
    ]).execute(req());

    // totalCollected agregado en SQL (findPaymentMethodAggregates) debe coincidir
    // con la suma manual de los montos de las filas (misma fuente, sin prorrateo).
    expect(dto.totals.totalCollected).toBe("450.0000");
    // byPaymentMethod ordenado desc por total, igual que CashCutAssembler.
    expect(dto.byPaymentMethod).toEqual([
      { paymentMethodId: "pm2", code: "TARJETA", label: "Tarjeta", count: 1, total: "300.0000" },
      { paymentMethodId: "pm1", code: "EFECTIVO", label: "Efectivo", count: 2, total: "150.0000" },
    ]);
  });
});
