import { PrismaClient, Prisma } from "@prisma/client";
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
import { resolveUnitDescriptions } from "@/shared/infrastructure/sat-codes/resolveUnitDescriptions";
import { isPrismaUniqueError, isPrismaNotFoundError } from "@/shared/infrastructure/prisma/errors";

const INCLUDE_WITH_RELATIONS = {
  department: { select: { name: true, providerId: true, provider: { select: { id: true, name: true } } } },
  taxRate: { select: { id: true, code: true, name: true, rate: true } },
} as const;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof INCLUDE_WITH_RELATIONS }>;

function decToNullableNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : value.toNumber();
}

function toProductWithDepartment(
  row: ProductRow,
  stock: number | null = null,
  unitDescription: string | null = null
): ProductWithDepartment {
  return {
    product: Product.create({
      id: row.id,
      code: row.code,
      name: row.name,
      unit: row.unit,
      satProductCode: row.satProductCode,
      departmentId: row.departmentId,
      taxRateId: row.taxRateId ?? null,
      ivaRate: decToNullableNumber(row.ivaRate),
      iepsRate: decToNullableNumber(row.iepsRate),
      imageUrl: row.imageUrl ?? null,
      manufactureDate: row.manufactureDate ?? null,
      acquisitionPrice: decToNullableNumber(row.acquisitionPrice),
      isTaxable: row.isTaxable,
      isActive: row.isActive,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }),
    departmentName: row.department?.name ?? "",
    taxRateCode: row.taxRate?.code ?? null,
    taxRate: row.taxRate
      ? { id: row.taxRate.id, code: row.taxRate.code, name: row.taxRate.name, rate: row.taxRate.rate.toNumber() }
      : null,
    providerId: row.department?.provider?.id ?? null,
    providerName: row.department?.provider?.name ?? null,
    stock,
    unitDescription,
  };
}



export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findAll({
    page,
    pageSize,
    includeInactive,
    search,
    departmentId,
    providerId,
    branchId,
    satProductCode,
  }: FindAllProductsOptions): Promise<{ items: ProductWithDepartment[]; total: number }> {
    const skip = (page - 1) * pageSize;

    const where: Prisma.ProductWhereInput = {
      ...(includeInactive ? {} : { isActive: true }),
      ...(departmentId ? { departmentId } : {}),
      ...(providerId ? { department: { providerId } } : {}),
      ...(satProductCode ? { satProductCode } : {}),
      // Aislamiento por sucursal: sólo productos asignados; sin includeInactive, sólo filas activas en la sucursal.
      ...(branchId ? { inventory: { some: { branchId, ...(includeInactive ? {} : { isActive: true }) } } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { code: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const include: Prisma.ProductInclude = {
      ...INCLUDE_WITH_RELATIONS,
      ...(branchId ? { inventory: { where: { branchId }, select: { quantity: true } } } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        include,
      }),
      this.prisma.product.count({ where }),
    ]);

    const typedRows = rows as unknown as (ProductRow & { inventory?: { quantity: Prisma.Decimal }[] })[];
    const unitMap = await resolveUnitDescriptions(this.prisma, typedRows.map((r) => r.unit));

    return {
      items: typedRows.map((row) => {
        const stockRow = row.inventory?.[0];
        return toProductWithDepartment(row, stockRow ? stockRow.quantity.toNumber() : null, unitMap.get(row.unit) ?? null);
      }),
      total,
    };
  }

  async findById(id: string): Promise<ProductWithDepartment | null> {
    const row = await this.prisma.product.findUnique({ where: { id }, include: INCLUDE_WITH_RELATIONS });
    if (!row) return null;
    const unitMap = await resolveUnitDescriptions(this.prisma, [row.unit]);
    return toProductWithDepartment(row, null, unitMap.get(row.unit) ?? null);
  }

  async exists(id: string): Promise<boolean> {
    const row = await this.prisma.product.findUnique({ where: { id }, select: { id: true } });
    return row !== null;
  }

  async create(data: CreateProductData): Promise<ProductWithDepartment> {
    try {
      const row = await this.prisma.product.create({
        data: {
          code: data.code,
          name: data.name,
          unit: data.unit,
          departmentId: data.departmentId,
          taxRateId: data.taxRateId ?? null,
          satProductCode: data.satProductCode ?? null,
          ivaRate: data.ivaRate ?? null,
          iepsRate: data.iepsRate ?? null,
          manufactureDate: data.manufactureDate ? new Date(data.manufactureDate) : null,
          acquisitionPrice: data.acquisitionPrice ?? null,
          ...(data.isTaxable !== undefined ? { isTaxable: data.isTaxable } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
        include: INCLUDE_WITH_RELATIONS,
      });
      const unitMap = await resolveUnitDescriptions(this.prisma, [row.unit]);
      return toProductWithDepartment(row, null, unitMap.get(row.unit) ?? null);
    } catch (err) {
      if (isPrismaUniqueError(err, "code")) throw new ProductCodeAlreadyInUseError(data.code);
      throw err;
    }
  }

  async update(id: string, data: UpdateProductData): Promise<ProductWithDepartment> {
    try {
      const row = await this.prisma.product.update({
        where: { id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.unit !== undefined ? { unit: data.unit } : {}),
          ...(data.departmentId !== undefined ? { departmentId: data.departmentId } : {}),
          ...("satProductCode" in data ? { satProductCode: data.satProductCode ?? null } : {}),
          ...("taxRateId" in data ? { taxRateId: data.taxRateId ?? null } : {}),
          ...("ivaRate" in data ? { ivaRate: data.ivaRate ?? null } : {}),
          ...("iepsRate" in data ? { iepsRate: data.iepsRate ?? null } : {}),
          ...("imageUrl" in data ? { imageUrl: data.imageUrl ?? null } : {}),
          ...("manufactureDate" in data
            ? { manufactureDate: data.manufactureDate ? new Date(data.manufactureDate) : null }
            : {}),
          ...("acquisitionPrice" in data ? { acquisitionPrice: data.acquisitionPrice ?? null } : {}),
          ...(data.isTaxable !== undefined ? { isTaxable: data.isTaxable } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
        include: INCLUDE_WITH_RELATIONS,
      });
      const unitMap = await resolveUnitDescriptions(this.prisma, [row.unit]);
      return toProductWithDepartment(row, null, unitMap.get(row.unit) ?? null);
    } catch (err) {
      if (isPrismaNotFoundError(err)) throw new ProductNotFoundError(id);
      throw err;
    }
  }

  async softDelete(id: string): Promise<void> {
    try {
      await this.prisma.product.update({ where: { id }, data: { isActive: false } });
    } catch (err) {
      if (isPrismaNotFoundError(err)) throw new ProductNotFoundError(id);
      throw err;
    }
  }
}
