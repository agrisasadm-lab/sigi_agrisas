import { BranchInventory } from "../../domain/entities/BranchInventory";

export interface BranchInventoryView {
  inventory: BranchInventory;
  productCode: string;
  productName: string;
  /** `products.is_active` global; `inventory.isActive` es sólo la bandera de la sucursal. */
  productIsActive: boolean;
}

/** active = fila activa en sucursal Y producto activo global; inactive = lo contrario; all = sin filtro. */
export type BranchInventoryStatusFilter = "active" | "inactive" | "all";

export interface FindAllBranchInventoryOptions {
  branchId: string;
  page: number;
  pageSize: number;
  search?: string;
  belowReorder?: boolean;
  status?: BranchInventoryStatusFilter;
}

export interface CreateBranchInventoryData {
  branchId: string;
  productId: string;
  quantity?: number;
  reservedQuantity?: number;
  reorderPoint?: number;
}

export interface UpdateBranchInventoryData {
  quantity?: number;
  reservedQuantity?: number;
  reorderPoint?: number;
  isActive?: boolean;
}

export interface BranchInventoryRepository {
  findAll(opts: FindAllBranchInventoryOptions): Promise<{ items: BranchInventoryView[]; total: number }>;
  findByBranchAndProduct(branchId: string, productId: string): Promise<BranchInventoryView | null>;
  create(data: CreateBranchInventoryData): Promise<BranchInventoryView>;
  update(id: string, data: UpdateBranchInventoryData): Promise<BranchInventoryView>;
  /** Atomically adds `delta` to quantity, rejecting if the result would be negative. */
  adjust(id: string, delta: number, reason?: string | null): Promise<BranchInventoryView>;
  delete(id: string): Promise<void>;
  /** IDs de productos asignados a la sucursal, activos en ella Y activos globalmente (mismo criterio que el catálogo por sucursal). */
  findActiveProductIdsByBranch(branchId: string): Promise<string[]>;
}
