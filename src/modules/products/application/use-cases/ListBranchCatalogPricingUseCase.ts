import { ProductPriceRepository } from "../ports/ProductPriceRepository";
import { ProductDosificationRepository } from "../ports/ProductDosificationRepository";
import { BranchCatalogPricingResponse } from "../dto/BranchCatalogPricingResponse";
import { toProductPriceDto } from "../mappers/toProductPriceDto";
import { toProductDosificationDto } from "../mappers/toProductDosificationDto";
import { ProductPriceBranchNotFoundError } from "../../domain/errors/ProductPriceBranchNotFoundError";
import type { PricingSettingsRepository } from "@/modules/settings/application/ports/PricingSettingsRepository";
import { BranchActiveLookup } from "./CreateProductPriceUseCase";
import type { BranchInventoryRepository } from "@/modules/inventory/application/ports/BranchInventoryRepository";

/**
 * Precios y dosificaciones de una sucursal en una sola lectura (sincronización del catálogo offline).
 * Solo incluye productos asignados y activos en la sucursal (y activos globalmente), igual que el
 * listado de productos por sucursal: el servidor no expone precios de productos fuera de su catálogo.
 */
export class ListBranchCatalogPricingUseCase {
  constructor(
    private readonly priceRepo: ProductPriceRepository,
    private readonly dosificationRepo: ProductDosificationRepository,
    private readonly pricingSettingsRepo: PricingSettingsRepository,
    private readonly branchRepo: BranchActiveLookup,
    private readonly branchInventoryRepo: Pick<BranchInventoryRepository, "findActiveProductIdsByBranch">
  ) {}

  async execute(branchId: string): Promise<BranchCatalogPricingResponse> {
    const branch = await this.branchRepo.findById(branchId);
    if (!branch) throw new ProductPriceBranchNotFoundError(branchId);

    const [allPrices, allDosifications, pricingSettings, activeProductIds] = await Promise.all([
      this.priceRepo.findByBranch(branchId),
      this.dosificationRepo.findAll(),
      this.pricingSettingsRepo.get(),
      this.branchInventoryRepo.findActiveProductIdsByBranch(branchId),
    ]);

    const available = new Set(activeProductIds);
    const prices = allPrices.filter((p) => available.has(p.productId));
    const dosifications = allDosifications.filter((d) => available.has(d.productId));

    const defaultByProduct = new Map(prices.filter((p) => p.isDefault).map((p) => [p.productId, p]));

    return {
      prices: prices.map(toProductPriceDto),
      dosifications: dosifications.map((d) =>
        toProductDosificationDto(d, defaultByProduct.get(d.productId), pricingSettings.dosificationSurchargePct)
      ),
    };
  }
}
