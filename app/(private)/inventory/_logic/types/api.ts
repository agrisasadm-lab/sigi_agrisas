export type InventoryStatusFilter = "all" | "active" | "inactive";

export interface BranchInventoryDto {
  id: string;
  branchId: string;
  productId: string;
  productCode: string;
  productName: string;
  quantity: number;
  reservedQuantity: number;
  reorderPoint: number;
  isActive: boolean;
  /** Estado global del producto (`products.is_active`). Efectivo = isActive && productIsActive. */
  productIsActive?: boolean;
  updatedAt: string;
  nearestExpirationDate: string | null;
  nearestExpirationLotNumber: string | null;
  expiryStatus: "ok" | "warning" | "critical" | null;
}

export interface ListBranchInventoryResponse {
  items: BranchInventoryDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ListBranchInventoryParams {
  branchId: string;
  page: number;
  pageSize: number;
  search?: string;
  belowReorder?: boolean;
  status?: InventoryStatusFilter;
}

export interface AssignProductBody {
  productId: string;
  quantity?: number;
  reservedQuantity?: number;
  reorderPoint?: number;
}

export interface UpdateInventoryBody {
  quantity?: number;
  reservedQuantity?: number;
  reorderPoint?: number;
  isActive?: boolean;
}

export interface AdjustStockBody {
  delta: number;
  reason?: string;
}
