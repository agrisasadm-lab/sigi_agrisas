export interface BranchInventoryDto {
  id: string;
  branchId: string;
  productId: string;
  productCode: string;
  productName: string;
  quantity: number;
  reservedQuantity: number;
  reorderPoint: number;
  /** Bandera de la sucursal (`branch_inventory.is_active`). */
  isActive: boolean;
  /** Estado global del producto (`products.is_active`); efectivo = isActive && productIsActive. */
  productIsActive: boolean;
  updatedAt: string;
  nearestExpirationDate: string | null;
  nearestExpirationLotNumber: string | null;
  expiryStatus: "ok" | "warning" | "critical" | null;
}
