import { BranchInventoryView } from "../ports/BranchInventoryRepository";
import { BranchInventoryDto } from "../dto/BranchInventoryDto";

export function toBranchInventoryDto({ inventory, productCode, productName, productIsActive }: BranchInventoryView): BranchInventoryDto {
  return {
    id: inventory.id,
    branchId: inventory.branchId,
    productId: inventory.productId,
    productCode,
    productName,
    quantity: inventory.quantity,
    reservedQuantity: inventory.reservedQuantity,
    reorderPoint: inventory.reorderPoint,
    isActive: inventory.isActive,
    productIsActive,
    updatedAt: inventory.updatedAt.toISOString(),
    nearestExpirationDate: null,
    nearestExpirationLotNumber: null,
    expiryStatus: null,
  };
}
