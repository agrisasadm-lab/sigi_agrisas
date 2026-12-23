import { PaymentRepository } from "../ports/PaymentRepository";
import { CustomerNotFoundError } from "@/modules/customers/domain/errors/CustomerNotFoundError";
import { CustomerNotAvailableInBranchError } from "../../domain/errors/CustomerNotAvailableInBranchError";
import { AccountDebtDto } from "../dto/PaymentDto";
import { toAccountDebtDto } from "../mappers/toPaymentDto";

export interface GetCustomerAccountDebtRequest {
  customerId: string;
  /** Resolved effective branchId (via resolveScopedBranchId at the controller); null = all branches (bypass only). */
  branchId: string | null;
}

export class GetCustomerAccountDebtUseCase {
  constructor(private readonly repo: PaymentRepository) {}

  async execute(req: GetCustomerAccountDebtRequest): Promise<AccountDebtDto> {
    if (req.branchId !== null) {
      try {
        await this.repo.assertCustomerInBranch(req.customerId, req.branchId);
      } catch (err) {
        // Cliente de otra sucursal: mismo resultado que inexistente (no revela existencia).
        if (err instanceof CustomerNotAvailableInBranchError) throw new CustomerNotFoundError(req.customerId);
        throw err;
      }
    }
    const summary = await this.repo.getAccountDebt(req.customerId, req.branchId);
    return toAccountDebtDto(summary);
  }
}
