import { CashCutFilters, CashCutPaymentMethodAggregateRow, CashCutRawRow } from "../../domain/value-objects/CashCutFilters";

export interface CashCutRepository {
  findRows(filters: CashCutFilters): Promise<CashCutRawRow[]>;
  /**
   * `count`/`total` por forma de pago agregados en SQL (SUM/COUNT, sin IVA
   * prorrateado). Ver design.md de `agregate-cash-cut-sql-totals` — totalIva
   * sigue viniendo de `CashCutAssembler.assemble(findRows(...))` porque
   * requiere el prorrateo por fila.
   */
  findPaymentMethodAggregates(filters: CashCutFilters): Promise<CashCutPaymentMethodAggregateRow[]>;
}
