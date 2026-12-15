export interface InventoryItem {
  id: string;
  branchId: string;
  productId: string;
  productCode: string;
  productName: string;
  quantity: number;
  reservedQuantity: number;
  reorderPoint: number;
  /** Estado en ESTA sucursal (independiente del estado global del producto). */
  isActive: boolean;
  /** Estado global del producto en catálogo; si es false la fila no es vendible aunque `isActive` sea true. */
  productIsActive: boolean;
  updatedAt: Date;
  nearestExpirationDate: Date | null;
  nearestExpirationLotNumber: string | null;
  expiryStatus: "ok" | "warning" | "critical" | null;
}
