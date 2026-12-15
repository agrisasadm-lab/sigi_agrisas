import type { BranchInventoryStatusFilter } from "../ports/BranchInventoryRepository";

export interface ListBranchInventoryRequest {
  branchId: string;
  page: number;
  pageSize: number;
  search?: string;
  belowReorder: boolean;
  status?: BranchInventoryStatusFilter;
}
