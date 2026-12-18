import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createElement } from "react";
import { parseListQuery } from "@/shared/infrastructure/http/parseListQuery";
import { GetInventoryStockReportUseCase } from "../../application/use-cases/GetInventoryStockReportUseCase";
import { GetPaymentHistoryReportUseCase } from "../../application/use-cases/GetPaymentHistoryReportUseCase";
import { GetAccountStatementsSummaryUseCase } from "../../application/use-cases/GetAccountStatementsSummaryUseCase";
import { GetAccountStatementLedgerUseCase } from "../../application/use-cases/GetAccountStatementLedgerUseCase";
import { GetAnticipoReceiptUseCase } from "../../application/use-cases/GetAnticipoReceiptUseCase";
import { GetSalesCutReportUseCase } from "../../application/use-cases/GetSalesCutReportUseCase";
import { GetCashCutReportUseCase } from "../../application/use-cases/GetCashCutReportUseCase";
import { GetDepartmentPriceListReportUseCase } from "../../application/use-cases/GetDepartmentPriceListReportUseCase";
import { GetPurchasesReportUseCase } from "../../application/use-cases/GetPurchasesReportUseCase";
import { GetProviderPaymentsReportUseCase } from "../../application/use-cases/GetProviderPaymentsReportUseCase";
import { GetSalesByProductReportUseCase } from "../../application/use-cases/GetSalesByProductReportUseCase";
import { GetCollectionsReportUseCase } from "../../application/use-cases/GetCollectionsReportUseCase";
import { GetTicketSettingsUseCase } from "@/modules/settings/application/use-cases/GetTicketSettingsUseCase";
import { toPdfIssuer } from "@/shared/infrastructure/pdf/pdfIssuer";
import { StatementCustomerNotFoundError } from "../../domain/errors/StatementCustomerNotFoundError";
import { AnticipoReceiptNotFoundError } from "../../domain/errors/AnticipoReceiptNotFoundError";
import { requirePermission } from "@/modules/rbac/infrastructure/http/requirePermission";
import { resolveScopedBranchId } from "@/modules/rbac/infrastructure/http/enforceBranchScope";
import { AuthorizationService } from "@/modules/rbac/application/ports/AuthorizationService";
import { pdfResponse, xlsxResponse, reportErrorResponse } from "./reportResponses";
import { exportRowLimit, reportTooLargeResponse } from "@/shared/infrastructure/http/exportLimits";


const cashCutFormatEnum = z.enum(["json", "pdf", "xlsx"], {
  errorMap: () => ({ message: "Invalid format. Allowed: json, pdf, xlsx" }),
}).default("json");

const stockQuerySchema = z.object({
  branchId: z.string().uuid("Invalid branchId").optional(),
  departmentId: z.string().uuid("Invalid departmentId").optional(),
  includeZeroStock: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined) return true;
      if (v === "true") return true;
      if (v === "false") return false;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid includeZeroStock" });
      return z.NEVER;
    }),
  format: cashCutFormatEnum,
});

const paymentQuerySchema = z.object({
  branchId: z.string().uuid("Invalid branchId").optional(),
  customerId: z.string().uuid("Invalid customerId").optional(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid startDate")
    .transform((v) => new Date(`${v}T00:00:00.000Z`))
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid endDate")
    .transform((v) => new Date(`${v}T00:00:00.000Z`))
    .optional(),
  format: cashCutFormatEnum,
});

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date")
  .transform((v) => new Date(`${v}T00:00:00.000Z`))
  .optional();

const uuidParamSchema = z.string().uuid("Invalid customerId");

const summaryQuerySchema = z.object({
  branchId: z.string().uuid("Invalid branchId").optional(),
  search: z
    .string()
    .optional()
    .transform((v) => v?.trim() || undefined)
    .pipe(z.string().min(2, "search must be at least 2 characters").optional()),
  from: dateOnly,
  to: dateOnly,
  onlyWithBalance: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "false") return false;
      if (v === "true") return true;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid onlyWithBalance" });
      return z.NEVER;
    }),
  format: cashCutFormatEnum,
});

const ledgerQuerySchema = z.object({
  branchId: z.string().uuid("Invalid branchId").optional(),
  from: dateOnly,
  to: dateOnly,
  history: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "true") return true;
      if (v === "false") return false;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid history" });
      return z.NEVER;
    }),
  sort: z
    .enum(["date", "invoice", "serie"], {
      errorMap: () => ({ message: "Invalid sort. Allowed: date, invoice, serie" }),
    })
    .default("date"),
  format: cashCutFormatEnum,
});

const receiptQuerySchema = z.object({
  format: z
    .enum(["pdf"], { errorMap: () => ({ message: "Invalid format. Allowed: pdf" }) })
    .default("pdf"),
});

const salesCutQuerySchema = z.object({
  preset: z.enum(["today"]).optional(),
  from: dateOnly,
  to: dateOnly,
  branchId: z.string().uuid("Invalid branchId").optional(),
  cashierId: z.string().uuid("Invalid cashierId").optional(),
  paymentMethodId: z.string().uuid("Invalid paymentMethodId").optional(),
  format: cashCutFormatEnum,
});

const requiredDate = (label: string) =>
  z
    .string({ required_error: `${label} is required` })
    .regex(/^\d{4}-\d{2}-\d{2}$/, `Invalid ${label}`)
    .transform((v) => new Date(`${v}T00:00:00.000Z`));

const cashCutQuerySchema = z.object({
  from: requiredDate("from"),
  to: requiredDate("to"),
  branchId: z.string().uuid("Invalid branchId").optional(),
  customerId: z.string().uuid("Invalid customerId").optional(),
  paymentMethodId: z.string().uuid("Invalid paymentMethodId").optional(),
  format: cashCutFormatEnum,
});

const departmentPriceListQuerySchema = z.object({
  departmentId: z.string().uuid("Invalid departmentId").optional(),
  branchId: z.string().uuid("Invalid branchId").optional(),
  format: cashCutFormatEnum,
});

const purchaseStatusEnum = z.enum(["completed", "cancelled"]).optional();

const purchasesQuerySchema = z.object({
  branchId: z.string().uuid("Invalid branchId").optional(),
  providerId: z.string().uuid("Invalid providerId").optional(),
  status: purchaseStatusEnum,
  from: dateOnly,
  to: dateOnly,
  format: cashCutFormatEnum,
});

const providerPaymentsQuerySchema = z.object({
  branchId: z.string().uuid("Invalid branchId").optional(),
  providerId: z.string().uuid("Invalid providerId").optional(),
  status: purchaseStatusEnum,
  from: dateOnly,
  to: dateOnly,
  format: cashCutFormatEnum,
});

const salesByProductQuerySchema = z.object({
  branchId: z.string().uuid("Invalid branchId").optional(),
  departmentId: z.string().uuid("Invalid departmentId").optional(),
  customerId: z.string().uuid("Invalid customerId").optional(),
  from: dateOnly,
  to: dateOnly,
  format: cashCutFormatEnum,
});

const customerCollectionsQuerySchema = z.object({
  branchId: z.string().uuid("Invalid branchId").optional(),
  customerId: z.string().uuid("Invalid customerId").optional(),
  from: requiredDate("from"),
  to: requiredDate("to"),
  format: cashCutFormatEnum,
});

export class ReportsController {
  constructor(
    private readonly stockUseCase: GetInventoryStockReportUseCase,
    private readonly paymentUseCase: GetPaymentHistoryReportUseCase,
    private readonly accountSummaryUseCase: GetAccountStatementsSummaryUseCase,
    private readonly accountLedgerUseCase: GetAccountStatementLedgerUseCase,
    private readonly anticipoReceiptUseCase: GetAnticipoReceiptUseCase,
    private readonly salesCutUseCase: GetSalesCutReportUseCase,
    private readonly cashCutUseCase: GetCashCutReportUseCase,
    private readonly departmentPriceListUseCase: GetDepartmentPriceListReportUseCase,
    private readonly purchasesUseCase: GetPurchasesReportUseCase,
    private readonly providerPaymentsUseCase: GetProviderPaymentsReportUseCase,
    private readonly salesByProductUseCase: GetSalesByProductReportUseCase,
    private readonly collectionsUseCase: GetCollectionsReportUseCase,
    private readonly authzService: AuthorizationService,
    private readonly getTicketSettingsUseCase: GetTicketSettingsUseCase
  ) {}

  async getInventoryStockReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:inventory_read", this.authzService);
    if (authError) return authError;

    const params = Object.fromEntries(new URL(req.url).searchParams.entries());
    const parsed = stockQuerySchema.safeParse(params);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json({ error: issue.message }, { status: 400 });
    }

    const { branchId, departmentId, includeZeroStock, format } = parsed.data;

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.stockUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        departmentId: departmentId ?? null,
        includeZeroStock,
        generatedBy: { userId, email },
      });

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { InventoryStockReportPdf } = await import("../pdf/InventoryStockReportPdf");
        const buffer = await renderToBuffer(createElement(InventoryStockReportPdf, { data: dto, issuer }) as never);
        const date = dto.generatedAt.split("T")[0];
        return pdfResponse(buffer, `stock-${date}.pdf`);
      }

      if (format === "xlsx") {
        const { buildInventoryStockWorkbook } = await import("../xlsx/buildInventoryStockWorkbook");
        const buffer = buildInventoryStockWorkbook(dto);
        const date = dto.generatedAt.split("T")[0];
        return xlsxResponse(buffer, `stock-${date}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getInventoryStockReport", err);
    }
  }

  async getPaymentHistoryReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "payments:report_read", this.authzService);
    if (authError) return authError;

    const params = Object.fromEntries(new URL(req.url).searchParams.entries());
    const parsed = paymentQuerySchema.safeParse(params);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json({ error: issue.message }, { status: 400 });
    }

    const { branchId, customerId, startDate, endDate, format } = parsed.data;

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.paymentUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        customerId: customerId ?? null,
        startDate: startDate ?? null,
        endDate: endDate ?? null,
        generatedBy: { userId, email },
      });

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { PaymentHistoryReportPdf } = await import("../pdf/PaymentHistoryReportPdf");
        const buffer = await renderToBuffer(
          createElement(PaymentHistoryReportPdf, { data: dto, issuer }) as never
        );
        const date = dto.generatedAt.split("T")[0];
        return pdfResponse(buffer, `payments-${date}.pdf`);
      }

      if (format === "xlsx") {
        const { buildPaymentHistoryWorkbook } = await import("../xlsx/buildPaymentHistoryWorkbook");
        const buffer = buildPaymentHistoryWorkbook(dto);
        const date = dto.generatedAt.split("T")[0];
        return xlsxResponse(buffer, `payments-${date}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getPaymentHistoryReport", err);
    }
  }

  async getAccountStatementsSummary(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:account_statements_read", this.authzService);
    if (authError) return authError;

    const { searchParams } = new URL(req.url);
    const pageParsed = parseListQuery(searchParams);
    if (!pageParsed.success) {
      return NextResponse.json({ error: pageParsed.error }, { status: 400 });
    }
    const params = Object.fromEntries(searchParams.entries());
    const parsed = summaryQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { branchId, search, from, to, onlyWithBalance, format } = parsed.data;
    const { page, pageSize } = pageParsed.data;

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.accountSummaryUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        search: search ?? null,
        from: from ?? null,
        to: to ?? null,
        onlyWithBalance,
        page,
        pageSize,
        generatedBy: { userId, email },
      });

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { AccountStatementSummaryPdf } = await import("../pdf/AccountStatementPdf");
        const buffer = await renderToBuffer(
          createElement(AccountStatementSummaryPdf, { data: dto, issuer }) as never
        );
        const date = dto.generatedAt.split("T")[0];
        return pdfResponse(buffer, `account-statements-${date}.pdf`);
      }

      if (format === "xlsx") {
        const { buildAccountStatementsSummaryWorkbook } = await import("../xlsx/buildAccountStatementsSummaryWorkbook");
        const buffer = buildAccountStatementsSummaryWorkbook(dto);
        const date = dto.generatedAt.split("T")[0];
        return xlsxResponse(buffer, `account-statements-${date}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getAccountStatementsSummary", err);
    }
  }

  async getAccountStatementLedger(req: NextRequest, customerId: string): Promise<NextResponse> {
    const idParsed = uuidParamSchema.safeParse(customerId);
    if (!idParsed.success) {
      return NextResponse.json({ error: idParsed.error.issues[0].message }, { status: 400 });
    }

    const authError = await requirePermission(req, "reports:account_statements_read", this.authzService);
    if (authError) return authError;

    const params = Object.fromEntries(new URL(req.url).searchParams.entries());
    const parsed = ledgerQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { branchId, from, to, history, sort, format } = parsed.data;

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.accountLedgerUseCase.execute({
        customerId: idParsed.data,
        branchId: scopeResult.branchId ?? null,
        from: from ?? null,
        to: to ?? null,
        history,
        sort,
        generatedBy: { userId, email },
      });

      if (format === "pdf" || format === "xlsx") {
        if (dto.movements.length > exportRowLimit(format)) {
          return reportTooLargeResponse(format, dto.movements.length);
        }
        const date = dto.generatedAt.split("T")[0];

        if (format === "xlsx") {
          const { buildAccountStatementLedgerWorkbook } = await import("../xlsx/buildAccountStatementLedgerWorkbook");
          const buffer = buildAccountStatementLedgerWorkbook(dto);
          return xlsxResponse(buffer, `account-statement-${dto.customer.code}-${date}.xlsx`);
        }

        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { AccountStatementLedgerPdf } = await import("../pdf/AccountStatementPdf");
        const buffer = await renderToBuffer(
          createElement(AccountStatementLedgerPdf, { data: dto, issuer }) as never
        );
        return pdfResponse(buffer, `account-statement-${dto.customer.code}-${date}.pdf`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      if (err instanceof StatementCustomerNotFoundError) {
        return NextResponse.json({ error: err.message }, { status: 404 });
      }
      return reportErrorResponse("getAccountStatementLedger", err);
    }
  }

  async getAnticipoReceipt(
    req: NextRequest,
    customerId: string,
    paymentId: string
  ): Promise<NextResponse> {
    const custParsed = uuidParamSchema.safeParse(customerId);
    if (!custParsed.success) {
      return NextResponse.json({ error: custParsed.error.issues[0].message }, { status: 400 });
    }
    const payParsed = z.string().uuid("Invalid paymentId").safeParse(paymentId);
    if (!payParsed.success) {
      return NextResponse.json({ error: payParsed.error.issues[0].message }, { status: 400 });
    }

    const authError = await requirePermission(req, "reports:account_statements_read", this.authzService);
    if (authError) return authError;

    const params = Object.fromEntries(new URL(req.url).searchParams.entries());
    const parsed = receiptQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const scopeResult = await resolveScopedBranchId(req, undefined, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.anticipoReceiptUseCase.execute({
        customerId: custParsed.data,
        paymentId: payParsed.data,
        branchId: scopeResult.branchId ?? null,
        generatedBy: { userId, email },
      });

      const settings = await this.getTicketSettingsUseCase.execute();
      const issuer = toPdfIssuer(settings);
      const { renderToBuffer } = await import("@react-pdf/renderer");
      const { AnticipoReceiptPdf } = await import("../pdf/AnticipoReceiptPdf");
      const buffer = await renderToBuffer(
        createElement(AnticipoReceiptPdf, { data: dto, issuer }) as never
      );
      const date = dto.generatedAt.split("T")[0];
      return pdfResponse(buffer, `anticipo-${dto.payment.folio}-${date}.pdf`);
    } catch (err) {
      if (err instanceof AnticipoReceiptNotFoundError) {
        return NextResponse.json({ error: err.message }, { status: 404 });
      }
      return reportErrorResponse("getAnticipoReceipt", err);
    }
  }

  async getSalesCutReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:sales_cut_read", this.authzService);
    if (authError) return authError;

    const params = Object.fromEntries(new URL(req.url).searchParams.entries());
    const parsed = salesCutQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { preset, branchId, cashierId, paymentMethodId, format } = parsed.data;

    // Resolver periodo: preset "today" (o sin from/to) → día UTC actual.
    let from: Date;
    let to: Date;
    if (preset === "today" || (!parsed.data.from && !parsed.data.to)) {
      const todayStr = new Date().toISOString().split("T")[0];
      from = new Date(`${todayStr}T00:00:00.000Z`);
      to = new Date(`${todayStr}T00:00:00.000Z`);
    } else {
      const todayStr = new Date().toISOString().split("T")[0];
      from = parsed.data.from ?? new Date(`${todayStr}T00:00:00.000Z`);
      to = parsed.data.to ?? new Date(`${todayStr}T00:00:00.000Z`);
    }
    if (from > to) {
      return NextResponse.json({ error: "from must be <= to" }, { status: 400 });
    }

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.salesCutUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        cashierId: cashierId ?? null,
        paymentMethodId: paymentMethodId ?? null,
        from,
        to,
        generatedBy: { userId, email },
      });
      if ((format === "pdf" || format === "xlsx") && dto.salesList.length > exportRowLimit(format)) {
        return reportTooLargeResponse(format, dto.salesList.length);
      }

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { SalesCutReportPdf } = await import("../pdf/SalesCutReportPdf");
        const buffer = await renderToBuffer(createElement(SalesCutReportPdf, { data: dto, issuer }) as never);
        return pdfResponse(buffer, `sales-cut-${dto.filters.from}_${dto.filters.to}.pdf`);
      }

      if (format === "xlsx") {
        const { buildSalesCutWorkbook } = await import("../xlsx/buildSalesCutWorkbook");
        const buffer = buildSalesCutWorkbook(dto);
        return xlsxResponse(buffer, `sales-cut-${dto.filters.from}_${dto.filters.to}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getSalesCutReport", err);
    }
  }

  async getCashCutReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:cash_cut_read", this.authzService);
    if (authError) return authError;

    const params = Object.fromEntries(new URL(req.url).searchParams.entries());
    const parsed = cashCutQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { from, to, branchId, customerId, paymentMethodId, format } = parsed.data;
    if (from > to) {
      return NextResponse.json({ error: "from must be <= to" }, { status: 400 });
    }

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.cashCutUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        customerId: customerId ?? null,
        paymentMethodId: paymentMethodId ?? null,
        from,
        to,
        generatedBy: { userId, email },
      });
      if ((format === "pdf" || format === "xlsx") && dto.rows.length > exportRowLimit(format)) {
        return reportTooLargeResponse(format, dto.rows.length);
      }

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { CashCutReportPdf } = await import("../pdf/CashCutReportPdf");
        const buffer = await renderToBuffer(createElement(CashCutReportPdf, { data: dto, issuer }) as never);
        return pdfResponse(buffer, `cash-cut-${dto.filters.from}_${dto.filters.to}.pdf`);
      }

      if (format === "xlsx") {
        const { buildCashCutWorkbook } = await import("../xlsx/buildCashCutWorkbook");
        const buffer = buildCashCutWorkbook(dto);
        return xlsxResponse(buffer, `cash-cut-${dto.filters.from}_${dto.filters.to}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getCashCutReport", err);
    }
  }

  async getDepartmentPriceListReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:inventory_read", this.authzService);
    if (authError) return authError;

    const params = Object.fromEntries(new URL(req.url).searchParams.entries());
    const parsed = departmentPriceListQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { departmentId, branchId, format } = parsed.data;

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.departmentPriceListUseCase.execute({
        departmentId: departmentId ?? null,
        branchId: scopeResult.branchId ?? null,
        generatedBy: { userId, email },
      });

      const date = dto.generatedAt.split("T")[0];

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { DepartmentPriceListReportPdf } = await import("../pdf/DepartmentPriceListReportPdf");
        const buffer = await renderToBuffer(
          createElement(DepartmentPriceListReportPdf, { data: dto, issuer }) as never
        );
        return pdfResponse(buffer, `inventory-by-department-${date}.pdf`);
      }

      if (format === "xlsx") {
        const { buildDepartmentPriceListWorkbook } = await import("../xlsx/buildDepartmentPriceListWorkbook");
        const buffer = buildDepartmentPriceListWorkbook(dto);
        return xlsxResponse(buffer, `inventory-by-department-${date}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getDepartmentPriceListReport", err);
    }
  }

  async getPurchasesReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:purchases_read", this.authzService);
    if (authError) return authError;

    const { searchParams } = new URL(req.url);
    const pageParsed = parseListQuery(searchParams);
    if (!pageParsed.success) {
      return NextResponse.json({ error: pageParsed.error }, { status: 400 });
    }
    const params = Object.fromEntries(searchParams.entries());
    const parsed = purchasesQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { branchId, providerId, status, from, to, format } = parsed.data;
    const { page, pageSize } = pageParsed.data;

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";
    const exportFormat = format === "pdf" || format === "xlsx" ? format : undefined;

    try {
      const { dto, tooLarge, total } = await this.purchasesUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        providerId: providerId ?? null,
        status: status ?? null,
        from: from ?? null,
        to: to ?? null,
        page,
        pageSize,
        exportRowLimit: exportFormat ? exportRowLimit(exportFormat) : undefined,
        generatedBy: { userId, email },
      });

      if (exportFormat && tooLarge) {
        return reportTooLargeResponse(exportFormat, total);
      }

      const date = dto.generatedAt.split("T")[0];

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { PurchasesReportPdf } = await import("../pdf/PurchasesReportPdf");
        const buffer = await renderToBuffer(createElement(PurchasesReportPdf, { data: dto, issuer }) as never);
        return pdfResponse(buffer, `purchases-${date}.pdf`);
      }

      if (format === "xlsx") {
        const { buildPurchasesReportWorkbook } = await import("../xlsx/buildPurchasesReportWorkbook");
        const buffer = buildPurchasesReportWorkbook(dto);
        return xlsxResponse(buffer, `purchases-${date}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getPurchasesReport", err);
    }
  }

  async getProviderPaymentsReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:purchases_read", this.authzService);
    if (authError) return authError;

    const { searchParams } = new URL(req.url);
    const pageParsed = parseListQuery(searchParams);
    if (!pageParsed.success) {
      return NextResponse.json({ error: pageParsed.error }, { status: 400 });
    }
    const params = Object.fromEntries(searchParams.entries());
    const parsed = providerPaymentsQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { branchId, providerId, status, from, to, format } = parsed.data;
    const { page, pageSize } = pageParsed.data;

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";
    const exportFormat = format === "pdf" || format === "xlsx" ? format : undefined;

    try {
      const { dto, tooLarge, total } = await this.providerPaymentsUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        providerId: providerId ?? null,
        status: status ?? null,
        from: from ?? null,
        to: to ?? null,
        page,
        pageSize,
        exportRowLimit: exportFormat ? exportRowLimit(exportFormat) : undefined,
        generatedBy: { userId, email },
      });

      if (exportFormat && tooLarge) {
        return reportTooLargeResponse(exportFormat, total);
      }

      const date = dto.generatedAt.split("T")[0];

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { ProviderPaymentsReportPdf } = await import("../pdf/ProviderPaymentsReportPdf");
        const buffer = await renderToBuffer(createElement(ProviderPaymentsReportPdf, { data: dto, issuer }) as never);
        return pdfResponse(buffer, `provider-payments-${date}.pdf`);
      }

      if (format === "xlsx") {
        const { buildProviderPaymentsReportWorkbook } = await import("../xlsx/buildProviderPaymentsReportWorkbook");
        const buffer = buildProviderPaymentsReportWorkbook(dto);
        return xlsxResponse(buffer, `provider-payments-${date}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getProviderPaymentsReport", err);
    }
  }

  async getSalesByProductReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:sales_by_product_read", this.authzService);
    if (authError) return authError;

    const { searchParams } = new URL(req.url);
    const pageParsed = parseListQuery(searchParams);
    if (!pageParsed.success) {
      return NextResponse.json({ error: pageParsed.error }, { status: 400 });
    }
    const params = Object.fromEntries(searchParams.entries());
    const parsed = salesByProductQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { branchId, departmentId, customerId, format } = parsed.data;
    const { page, pageSize } = pageParsed.data;

    const todayStr = new Date().toISOString().split("T")[0];
    const from = parsed.data.from ?? new Date(`${todayStr}T00:00:00.000Z`);
    const to = parsed.data.to ?? new Date(`${todayStr}T00:00:00.000Z`);
    if (from > to) {
      return NextResponse.json({ error: "from must be <= to" }, { status: 400 });
    }

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";
    const exportFormat = format === "pdf" || format === "xlsx" ? format : undefined;

    try {
      const { dto, tooLarge, total } = await this.salesByProductUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        departmentId: departmentId ?? null,
        customerId: customerId ?? null,
        from,
        to,
        page,
        pageSize,
        exportRowLimit: exportFormat ? exportRowLimit(exportFormat) : undefined,
        generatedBy: { userId, email },
      });

      if (exportFormat && tooLarge) {
        return reportTooLargeResponse(exportFormat, total);
      }

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { SalesByProductReportPdf } = await import("../pdf/SalesByProductReportPdf");
        const buffer = await renderToBuffer(createElement(SalesByProductReportPdf, { data: dto, issuer }) as never);
        return pdfResponse(buffer, `sales-by-product-${dto.filters.from}_${dto.filters.to}.pdf`);
      }

      if (format === "xlsx") {
        const { buildSalesByProductReportWorkbook } = await import("../xlsx/buildSalesByProductReportWorkbook");
        const buffer = buildSalesByProductReportWorkbook(dto);
        return xlsxResponse(buffer, `sales-by-product-${dto.filters.from}_${dto.filters.to}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getSalesByProductReport", err);
    }
  }

  async getCustomerCollectionsReport(req: NextRequest): Promise<NextResponse> {
    const authError = await requirePermission(req, "reports:customer_collections_read", this.authzService);
    if (authError) return authError;

    const params = Object.fromEntries(new URL(req.url).searchParams.entries());
    const parsed = customerCollectionsQuerySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { branchId, customerId, from, to, format } = parsed.data;
    if (from > to) {
      return NextResponse.json({ error: "from must be <= to" }, { status: 400 });
    }

    const scopeResult = await resolveScopedBranchId(req, branchId, this.authzService);
    if (scopeResult instanceof NextResponse) return scopeResult;

    const userId = req.headers.get("x-user-id")!;
    const email = req.headers.get("x-user-email") ?? "";

    try {
      const dto = await this.collectionsUseCase.execute({
        branchId: scopeResult.branchId ?? null,
        customerId: customerId ?? null,
        from,
        to,
        generatedBy: { userId, email },
      });

      if (format === "pdf") {
        const settings = await this.getTicketSettingsUseCase.execute();
        const issuer = toPdfIssuer(settings);
        const { renderToBuffer } = await import("@react-pdf/renderer");
        const { CollectionsReportPdf } = await import("../pdf/CollectionsReportPdf");
        const buffer = await renderToBuffer(createElement(CollectionsReportPdf, { data: dto, issuer }) as never);
        return pdfResponse(buffer, `customer-collections-${dto.filters.from}_${dto.filters.to}.pdf`);
      }

      if (format === "xlsx") {
        const { buildCollectionsReportWorkbook } = await import("../xlsx/buildCollectionsReportWorkbook");
        const buffer = buildCollectionsReportWorkbook(dto);
        return xlsxResponse(buffer, `customer-collections-${dto.filters.from}_${dto.filters.to}.xlsx`);
      }

      return NextResponse.json(dto);
    } catch (err) {
      return reportErrorResponse("getCustomerCollectionsReport", err);
    }
  }
}
