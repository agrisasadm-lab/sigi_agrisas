import { CustomerPayment } from "../../domain/entities/CustomerPayment";
import { SalePaymentStatus } from "../../domain/value-objects/SalePaymentStatus";

export interface CreatePaymentItemInput {
  saleItemId: string;
  amount: number;
}

export interface CreatePaymentInput {
  saleId: string;
  customerId: string;
  userId: string;
  branchId: string;
  paymentMethodId: string;
  folioId: string;
  amount: number;
  notes: string | null;
  /** null = caller has branches:access_all bypass; non-null = must match sale.branchId */
  callerBranchId: string | null;
  /** Optional per-line breakdown; when present, SUM(items[].amount) must equal amount. */
  items?: CreatePaymentItemInput[];
}

export interface PaymentDisplayJoins {
  saleFolioCode: string | null;
  customerName: string;
  userName: string;
  branchName: string;
  paymentMethodCode: string;
  saleTotal: number | null;
  salePaidAmount: number | null;
  salePaymentStatus: SalePaymentStatus | null;
}

export interface PaymentListRow {
  payment: CustomerPayment;
  joins: PaymentDisplayJoins;
}

export interface ListPaymentsFilters {
  branchId?: string;
  saleId?: string;
  customerId?: string;
  userId?: string;
  paymentMethodId?: string;
  statuses?: string[];
  from?: Date;
  to?: Date;
}

export interface ListPaymentsPagination {
  page: number;
  pageSize: number;
}

export interface PaymentWithSale {
  payment: CustomerPayment;
  sale: {
    id: string;
    folioCode: string;
    folioNumber: number;
    total: number;
    paidAmount: number;
    paymentStatus: SalePaymentStatus;
    branchId: string;
    customerId: string | null;
  } | null;
  joins?: PaymentDisplayJoins;
}

export interface LineBalance {
  saleItemId: string;
  productNameSnapshot: string;
  lineTotal: number;
  paidAmount: number;
  dueAmount: number;
}

export interface SaleTotals {
  saleId: string;
  saleBranchId: string;
  saleTotal: number;
  salePaidAmount: number;
  salePaymentStatus: SalePaymentStatus;
  lineBalances: LineBalance[];
}

export interface HistoryFilters extends ListPaymentsFilters {
  productId?: string;
}

export interface HistoryResult {
  items: PaymentHistoryItem[];
  total: number;
  totalAmountCompleted: string;
  totalAmountCancelled: string;
  completedCount: number;
  cancelledCount: number;
}

export interface PaymentHistoryItem {
  id: string;
  createdAt: Date;
  folioCode: string;
  saleId: string | null;
  saleFolioCode: string | null;
  customerId: string;
  customerName: string;
  userId: string;
  userName: string;
  branchId: string;
  branchName: string;
  paymentMethodCode: string;
  amount: number;
  status: string;
  cancelledAt: Date | null;
  saleTotal: number | null;
  salePaidAmount: number | null;
  salePaymentStatus: SalePaymentStatus | null;
}

export interface PendingSaleSummary {
  saleId: string;
  folioCode: string;
  total: number;
  paidAmount: number;
  due: number;
  createdAt: Date;
}

export interface AccountDebtSummary {
  currentBalance: number;
  pendingSales: PendingSaleSummary[];
  accountDebt: number;
}

export interface CreateAccountPaymentInput {
  customerId: string;
  userId: string;
  paymentMethodId: string;
  folioId: string;
  amount: number;
  notes: string | null;
  /** Resolved effective branchId (via resolveScopedBranchId at the controller); always non-null — the account-payment row needs a concrete branch. */
  branchId: string;
}

export interface PaymentRepository {
  createCompleted(input: CreatePaymentInput): Promise<PaymentWithSale>;
  createAccountCompleted(input: CreateAccountPaymentInput): Promise<PaymentWithSale>;
  /**
   * Verifica que el cliente exista y tenga membresía (`customer_branches`) en la sucursal.
   * Lanza CustomerNotFoundError si no existe y CustomerNotAvailableInBranchError si no pertenece a la sucursal.
   */
  assertCustomerInBranch(customerId: string, branchId: string): Promise<void>;
  /** branchId: null = resolved as "all branches" (bypass, no explicit branchId); otherwise scoped to that branch. */
  getAccountDebt(customerId: string, branchId: string | null): Promise<AccountDebtSummary>;
  markCancelled(id: string, reason: string | null, userId: string): Promise<PaymentWithSale>;
  findById(id: string): Promise<PaymentWithSale | null>;
  list(
    filters: ListPaymentsFilters,
    pagination: ListPaymentsPagination
  ): Promise<{ items: PaymentListRow[]; total: number }>;
  listBySale(saleId: string): Promise<{ items: PaymentListRow[]; saleTotals: SaleTotals }>;
  findHistory(
    filters: HistoryFilters,
    pagination?: ListPaymentsPagination
  ): Promise<HistoryResult>;
}
