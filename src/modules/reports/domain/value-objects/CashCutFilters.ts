/** Filtros del corte de caja (cobranza). `from`/`to` obligatorios (sin preset "hoy"). */
export interface CashCutFilters {
  branchId: string | null;
  customerId: string | null;
  paymentMethodId: string | null;
  from: Date;
  to: Date;
}

/**
 * Fila agregada por forma de pago (SUM(amount)/COUNT(*) en SQL, sin IVA prorrateado:
 * `amount` es la suma exacta de `customer_payments.amount` — no involucra división ni
 * prorrateo, así que agregarla en SQL es equivalente byte-a-byte a sumarla en JS).
 */
export interface CashCutPaymentMethodAggregateRow {
  paymentMethodId: string;
  code: string;
  label: string;
  count: number;
  total: number;
}

/** Fila cruda de cobranza devuelta por el repositorio (un abono, sin cálculos derivados). */
export interface CashCutRawRow {
  paymentId: string;
  saleId: string;
  customerId: string;
  customerCode: string;
  docto: string;
  factura: string;
  customerName: string;
  facturaDate: Date;
  amount: number;
  paymentMethodId: string;
  paymentMethodCode: string;
  paymentMethodName: string;
  reference: string | null;
  collectedAt: Date;
  saleTaxTotal: number;
  saleSubtotal: number;
  saleTotal: number;
}
