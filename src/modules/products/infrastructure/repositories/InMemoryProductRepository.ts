import { randomUUID } from "crypto";
import {
  ProductRepository,
  ProductWithDepartment,
  CreateProductData,
  UpdateProductData,
  FindAllProductsOptions,
} from "../../application/ports/ProductRepository";
import { Product } from "../../domain/entities/Product";
import { ProductNotFoundError } from "../../domain/errors/ProductNotFoundError";
import { ProductCodeAlreadyInUseError } from "../../domain/errors/ProductCodeAlreadyInUseError";

function makeId(): string {
  return randomUUID();
}

export class InMemoryProductRepository implements ProductRepository {
  private store: Product[] = [];
  private departmentNames = new Map<string, string>();
  private taxRates = new Map<string, { code: string; name: string; rate: number }>();
  private inventory = new Map<string, number>();
  private inactiveInBranch = new Set<string>();

  setDepartmentName(departmentId: string, name: string): void {
    this.departmentNames.set(departmentId, name);
  }

  setTaxRate(taxRateId: string, data: { code: string; name: string; rate: number }): void {
    this.taxRates.set(taxRateId, data);
  }

  setStock(branchId: string, productId: string, quantity: number): void {
    this.inventory.set(`${branchId}:${productId}`, quantity);
  }

  /** Simula branch_inventory.is_active (default true). */
  setBranchActive(branchId: string, productId: string, isActive: boolean): void {
    const key = `${branchId}:${productId}`;
    if (isActive) this.inactiveInBranch.delete(key);
    else this.inactiveInBranch.add(key);
  }

  private wrap(product: Product, branchId?: string): ProductWithDepartment {
    const taxRate = product.taxRateId ? this.taxRates.get(product.taxRateId) ?? null : null;
    return {
      product,
      departmentName: this.departmentNames.get(product.departmentId) ?? "",
      taxRateCode: taxRate?.code ?? null,
      taxRate: taxRate && product.taxRateId ? { id: product.taxRateId, code: taxRate.code, name: taxRate.name, rate: taxRate.rate } : null,
      providerName: null,
      providerId: null,
      stock: branchId ? this.inventory.get(`${branchId}:${product.id}`) ?? null : null,
      unitDescription: null,
    };
  }

  async findAll({
    page,
    pageSize,
    includeInactive,
    search,
    departmentId,
    branchId,
  }: FindAllProductsOptions): Promise<{ items: ProductWithDepartment[]; total: number }> {
    let items = includeInactive ? this.store : this.store.filter((p) => p.isActive);

    if (departmentId) {
      items = items.filter((p) => p.departmentId === departmentId);
    }

    if (branchId) {
      items = items.filter((p) => {
        const key = `${branchId}:${p.id}`;
        if (!this.inventory.has(key)) return false;
        return includeInactive || !this.inactiveInBranch.has(key);
      });
    }

    if (search) {
      const q = search.toLowerCase();
      items = items.filter(
        (p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
      );
    }

    const total = items.length;
    const start = (page - 1) * pageSize;
    return { items: items.slice(start, start + pageSize).map((p) => this.wrap(p, branchId)), total };
  }

  async findById(id: string): Promise<ProductWithDepartment | null> {
    const found = this.store.find((p) => p.id === id);
    return found ? this.wrap(found) : null;
  }

  async exists(id: string): Promise<boolean> {
    return this.store.some((p) => p.id === id);
  }

  async create(data: CreateProductData): Promise<ProductWithDepartment> {
    if (this.store.some((p) => p.code === data.code)) {
      throw new ProductCodeAlreadyInUseError(data.code);
    }
    const now = new Date();
    const product = Product.create({
      id: makeId(),
      code: data.code,
      name: data.name,
      unit: data.unit,
      satProductCode: data.satProductCode ?? null,
      departmentId: data.departmentId,
      taxRateId: data.taxRateId ?? null,
      ivaRate: data.ivaRate ?? null,
      iepsRate: data.iepsRate ?? null,
      isTaxable: data.isTaxable ?? false,
      imageUrl: null,
      manufactureDate: data.manufactureDate ? new Date(data.manufactureDate) : null,
      acquisitionPrice: data.acquisitionPrice ?? null,
      isActive: data.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    });
    this.store.push(product);
    return this.wrap(product);
  }

  async update(id: string, data: UpdateProductData): Promise<ProductWithDepartment> {
    const idx = this.store.findIndex((p) => p.id === id);
    if (idx === -1) throw new ProductNotFoundError(id);

    const existing = this.store[idx];
    const updated = Product.create({
      id: existing.id,
      code: existing.code,
      name: data.name ?? existing.name,
      unit: data.unit ?? existing.unit,
      satProductCode: "satProductCode" in data ? data.satProductCode ?? null : existing.satProductCode,
      departmentId: data.departmentId ?? existing.departmentId,
      taxRateId: "taxRateId" in data ? data.taxRateId ?? null : existing.taxRateId,
      ivaRate: "ivaRate" in data ? data.ivaRate ?? null : existing.ivaRate,
      iepsRate: "iepsRate" in data ? data.iepsRate ?? null : existing.iepsRate,
      isTaxable: "isTaxable" in data && data.isTaxable !== undefined ? data.isTaxable : existing.isTaxable,
      imageUrl: "imageUrl" in data ? data.imageUrl ?? null : existing.imageUrl,
      manufactureDate: "manufactureDate" in data ? (data.manufactureDate ? new Date(data.manufactureDate) : null) : existing.manufactureDate,
      acquisitionPrice: "acquisitionPrice" in data ? data.acquisitionPrice ?? null : existing.acquisitionPrice,
      isActive: data.isActive ?? existing.isActive,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
    });
    this.store[idx] = updated;
    return this.wrap(updated);
  }

  async softDelete(id: string): Promise<void> {
    const idx = this.store.findIndex((p) => p.id === id);
    if (idx === -1) throw new ProductNotFoundError(id);
    await this.update(id, { isActive: false });
  }

  reset(): void {
    this.store = [];
    this.departmentNames.clear();
    this.inventory.clear();
    this.inactiveInBranch.clear();
  }
}
