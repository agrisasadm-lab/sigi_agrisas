import { Prisma, PrismaClient } from "@prisma/client";
import { CashCutRepository } from "../../application/ports/CashCutRepository";
import { CashCutFilters, CashCutPaymentMethodAggregateRow, CashCutRawRow } from "../../domain/value-objects/CashCutFilters";

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}

export class PrismaCashCutRepository implements CashCutRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Mismo WHERE para `findRows` y `findPaymentMethodAggregates` — una sola fuente de verdad del filtro. */
  private where(filters: CashCutFilters): Prisma.CustomerPaymentWhereInput {
    return {
      status: "completed",
      // Account payments (saleId=null, "abono a saldo general") have no
      // invoice to prorate IVA against — this report's shape is inherently
      // sale-centric (factura, saleTaxTotal/Subtotal/Total), so they are
      // excluded here. They still appear in /payments and reduce
      // customer.currentBalance normally; this is a known, deliberate gap
      // in this specific report, not a data-loss bug.
      saleId: { not: null },
      createdAt: { gte: filters.from, lte: endOfDay(filters.to) },
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.customerId ? { customerId: filters.customerId } : {}),
      ...(filters.paymentMethodId ? { paymentMethodId: filters.paymentMethodId } : {}),
    };
  }

  async findRows(filters: CashCutFilters): Promise<CashCutRawRow[]> {
    const payments = await this.prisma.customerPayment.findMany({
      where: this.where(filters),
      select: {
        id: true,
        saleId: true,
        customerId: true,
        folioCode: true,
        amount: true,
        paymentMethodId: true,
        notes: true,
        createdAt: true,
        sale: { select: { folioCode: true, createdAt: true, taxTotal: true, subtotal: true, total: true } },
        customer: { select: { code: true, name: true } },
        paymentMethod: { select: { code: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    return payments.map((p) => ({
      paymentId: p.id,
      saleId: p.saleId!,
      customerId: p.customerId,
      customerCode: p.customer.code,
      docto: p.folioCode,
      factura: p.sale!.folioCode,
      customerName: p.customer.name,
      facturaDate: p.sale!.createdAt,
      amount: Number(p.amount),
      paymentMethodId: p.paymentMethodId,
      paymentMethodCode: p.paymentMethod.code,
      paymentMethodName: p.paymentMethod.name,
      reference: p.notes,
      collectedAt: p.createdAt,
      saleTaxTotal: Number(p.sale!.taxTotal),
      saleSubtotal: Number(p.sale!.subtotal),
      saleTotal: Number(p.sale!.total),
    }));
  }

  async findPaymentMethodAggregates(filters: CashCutFilters): Promise<CashCutPaymentMethodAggregateRow[]> {
    const group = await this.prisma.customerPayment.groupBy({
      by: ["paymentMethodId"],
      where: this.where(filters),
      _sum: { amount: true },
      _count: { _all: true },
    });

    if (group.length === 0) return [];

    const paymentMethods = await this.prisma.paymentMethod.findMany({
      where: { id: { in: group.map((g) => g.paymentMethodId) } },
      select: { id: true, code: true, name: true },
    });
    const pmMap = new Map(paymentMethods.map((pm) => [pm.id, pm]));

    return group.map((g) => {
      const pm = pmMap.get(g.paymentMethodId);
      return {
        paymentMethodId: g.paymentMethodId,
        code: pm?.code ?? g.paymentMethodId,
        label: pm?.name ?? g.paymentMethodId,
        count: g._count._all,
        total: Number(g._sum.amount ?? 0),
      };
    });
  }
}
