// Prevent Prisma instantiation in rbacContainer fallback
jest.mock("@/modules/rbac/infrastructure/di/container", () => ({
  rbacContainer: {
    authorizationService: {
      userCan: jest.fn().mockResolvedValue(false),
      listUserPermissions: jest.fn().mockResolvedValue([]),
      invalidate: jest.fn(),
      invalidateByRole: jest.fn().mockResolvedValue(undefined),
    },
  },
}));

// @react-pdf/renderer is a server-only lib; mock it for node test env
jest.mock("@react-pdf/renderer", () => ({
  renderToBuffer: jest.fn().mockResolvedValue(Buffer.from("%PDF-1.4 mock")),
  Document: ({ children }: { children: React.ReactNode }) => children,
  Page: ({ children }: { children: React.ReactNode }) => children,
  Text: ({ children }: { children: React.ReactNode }) => children,
  View: ({ children }: { children: React.ReactNode }) => children,
  StyleSheet: { create: (s: unknown) => s },
}));

// PaymentHistoryPdf uses JSX which Jest node env can't parse; mock the whole module
jest.mock("@/modules/payments/infrastructure/pdf/PaymentHistoryPdf", () => ({
  PaymentHistoryPdf: () => null,
}));

import { NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { PaymentsController } from "@/modules/payments/infrastructure/http/PaymentsController";
import { InMemoryPaymentRepository } from "@/modules/payments/infrastructure/repositories/InMemoryPaymentRepository";
import { RegisterPaymentUseCase } from "@/modules/payments/application/use-cases/RegisterPaymentUseCase";
import { RegisterAccountPaymentUseCase } from "@/modules/payments/application/use-cases/RegisterAccountPaymentUseCase";
import { GetCustomerAccountDebtUseCase } from "@/modules/payments/application/use-cases/GetCustomerAccountDebtUseCase";
import { CancelPaymentUseCase } from "@/modules/payments/application/use-cases/CancelPaymentUseCase";
import { ListPaymentsUseCase } from "@/modules/payments/application/use-cases/ListPaymentsUseCase";
import { GetPaymentUseCase } from "@/modules/payments/application/use-cases/GetPaymentUseCase";
import { ListPaymentsBySaleUseCase } from "@/modules/payments/application/use-cases/ListPaymentsBySaleUseCase";
import { GetPaymentHistoryReportUseCase } from "@/modules/payments/application/use-cases/GetPaymentHistoryReportUseCase";
import { AuthorizationService } from "@/modules/rbac/application/ports/AuthorizationService";
import { GetTicketSettingsUseCase } from "@/modules/settings/application/use-cases/GetTicketSettingsUseCase";
import { InMemoryTicketSettingsRepository } from "@/modules/settings/infrastructure/repositories/InMemoryTicketSettingsRepository";

const VALID_UUID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const BRANCH_ID = "33333333-3333-3333-3333-333333333333";
const SALE_ID = "44444444-4444-4444-4444-444444444444";
const CUSTOMER_ID = "55555555-5555-5555-5555-555555555555";
const PM_ID = "66666666-6666-6666-6666-666666666666";
const FOLIO_ID = "77777777-7777-7777-7777-777777777777";

function makeAuthz(bypass: boolean): AuthorizationService {
  return {
    userCan: jest.fn().mockResolvedValue(bypass),
    listUserPermissions: jest.fn().mockResolvedValue([]),
    invalidate: jest.fn(),
    invalidateByRole: jest.fn().mockResolvedValue(undefined),
  };
}

function makeRepo() {
  const repo = new InMemoryPaymentRepository();
  repo.seedSale({
    id: SALE_ID,
    folioCode: "VNT-000001",
    folioNumber: 1,
    branchId: BRANCH_ID,
    customerId: CUSTOMER_ID,
    total: 1000,
    paidAmount: 0,
    paymentStatus: "pending",
    isCredit: true,
    status: "completed",
  });
  repo.seedCustomer({ id: CUSTOMER_ID, currentBalance: 1000, creditLimit: 5000 });
  return repo;
}

function buildController(opts: { bypass?: boolean; repo?: InMemoryPaymentRepository } = {}): PaymentsController {
  const repo = opts.repo ?? makeRepo();
  const authz = makeAuthz(opts.bypass ?? false);
  return new PaymentsController(
    new RegisterPaymentUseCase(repo),
    new CancelPaymentUseCase(repo),
    new ListPaymentsUseCase(repo),
    new GetPaymentUseCase(repo),
    new ListPaymentsBySaleUseCase(repo),
    new GetPaymentHistoryReportUseCase(repo),
    authz,
    new GetTicketSettingsUseCase(new InMemoryTicketSettingsRepository()),
    new RegisterAccountPaymentUseCase(repo),
    new GetCustomerAccountDebtUseCase(repo)
  );
}

function postReq(url: string, body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "x-user-id": USER_ID, "x-user-branch-id": BRANCH_ID, ...headers },
  });
}

function getReq(url: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    headers: { "x-user-id": USER_ID, "x-user-branch-id": BRANCH_ID, ...headers },
  });
}

const validRegisterBody = {
  saleId: SALE_ID,
  paymentMethodId: PM_ID,
  folioId: FOLIO_ID,
  amount: 300,
  notes: null,
};

describe("PaymentsController — register (POST /payments)", () => {
  it("returns 201 with payment dto on success", async () => {
    const res = await buildController({ bypass: true }).register(postReq("/payments", validRegisterBody));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("completed");
    expect(body.amount).toBe("300.0000");
    expect(body.sale.paymentStatus).toBe("partial");
  });

  it("returns 403 when user lacks payments:create", async () => {
    const res = await buildController({ bypass: false }).register(
      postReq("/payments", validRegisterBody, { "x-user-id": USER_ID })
    );
    expect(res.status).toBe(403);
  });

  it("returns 401 when x-user-id is missing", async () => {
    const res = await buildController({ bypass: false }).register(
      postReq("/payments", validRegisterBody, { "x-user-id": "", "x-user-branch-id": "" })
    );
    expect(res.status).toBe(401);
  });

  it("returns 400 when amount is missing", async () => {
    const { amount: _, ...bodyWithoutAmount } = validRegisterBody;
    const res = await buildController({ bypass: true }).register(postReq("/payments", bodyWithoutAmount));
    expect(res.status).toBe(400);
  });

  it("returns 400 when amount is zero", async () => {
    const res = await buildController({ bypass: true }).register(
      postReq("/payments", { ...validRegisterBody, amount: 0 })
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 when saleId is not a UUID", async () => {
    const res = await buildController({ bypass: true }).register(
      postReq("/payments", { ...validRegisterBody, saleId: "not-a-uuid" })
    );
    expect(res.status).toBe(400);
  });

  it("returns 409 SaleNotPayable when sale is not credit", async () => {
    const repo = new InMemoryPaymentRepository();
    repo.seedSale({
      id: SALE_ID,
      folioCode: "VNT-1",
      folioNumber: 1,
      branchId: BRANCH_ID,
      customerId: CUSTOMER_ID,
      total: 1000,
      paidAmount: 1000,
      paymentStatus: "paid",
      isCredit: false,
      status: "completed",
    });
    const res = await buildController({ bypass: true, repo }).register(postReq("/payments", validRegisterBody));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("SaleNotPayable");
    expect(body.reason).toBe("not_credit");
  });

  it("returns 409 SaleNotPayable when sale is cancelled", async () => {
    const repo = new InMemoryPaymentRepository();
    repo.seedSale({
      id: SALE_ID,
      folioCode: "VNT-1",
      folioNumber: 1,
      branchId: BRANCH_ID,
      customerId: CUSTOMER_ID,
      total: 1000,
      paidAmount: 0,
      paymentStatus: "pending",
      isCredit: true,
      status: "cancelled",
    });
    const res = await buildController({ bypass: true, repo }).register(postReq("/payments", validRegisterBody));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("SaleNotPayable");
    expect(body.status).toBe("cancelled");
  });

  it("returns 409 PaymentExceedsDueAmount when amount > remaining", async () => {
    const res = await buildController({ bypass: true }).register(
      postReq("/payments", { ...validRegisterBody, amount: 9999 })
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("PaymentExceedsDueAmount");
    expect(body.due).toBe("1000.0000");
  });

  it("returns 404 when sale does not exist", async () => {
    const res = await buildController({ bypass: true }).register(
      postReq("/payments", { ...validRegisterBody, saleId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" })
    );
    expect(res.status).toBe(404);
  });

  it("returns 403 when operator tries to register payment on different branch", async () => {
    const authz: AuthorizationService = {
      userCan: jest.fn().mockImplementation(async (_userId: string, permission: string) => {
        if (permission === "payments:create") return true;
        return false;
      }),
      listUserPermissions: jest.fn().mockResolvedValue([]),
      invalidate: jest.fn(),
      invalidateByRole: jest.fn().mockResolvedValue(undefined),
    };
    const repo = makeRepo();
    const controller = new PaymentsController(
      new RegisterPaymentUseCase(repo),
      new CancelPaymentUseCase(repo),
      new ListPaymentsUseCase(repo),
      new GetPaymentUseCase(repo),
      new ListPaymentsBySaleUseCase(repo),
      new GetPaymentHistoryReportUseCase(repo),
      authz,
      new GetTicketSettingsUseCase(new InMemoryTicketSettingsRepository()),
      new RegisterAccountPaymentUseCase(repo),
      new GetCustomerAccountDebtUseCase(repo)
    );

    // The sale is on BRANCH_ID, but user is on "other-branch"
    const res = await controller.register(
      postReq("/payments", validRegisterBody, { "x-user-branch-id": "other-branch" })
    );
    expect(res.status).toBe(403);
  });
});

const LINE_A = "88888888-8888-8888-8888-888888888888";
const LINE_B = "99999999-9999-9999-9999-999999999999";

function makeRepoWithLines() {
  const repo = makeRepo();
  repo.seedSaleItem({ id: LINE_A, saleId: SALE_ID, lineTotal: 600, productNameSnapshot: "Producto A" });
  repo.seedSaleItem({ id: LINE_B, saleId: SALE_ID, lineTotal: 400, productNameSnapshot: "Producto B" });
  return repo;
}

describe("PaymentsController — register with per-line items (POST /payments)", () => {
  it("returns 201 with items breakdown on success", async () => {
    const repo = makeRepoWithLines();
    const res = await buildController({ bypass: true, repo }).register(
      postReq("/payments", {
        ...validRegisterBody,
        amount: 300,
        items: [{ saleItemId: LINE_A, amount: 300 }],
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].saleItemId).toBe(LINE_A);
  });

  it("returns 409 PaymentExceedsLineDueAmount when a line amount exceeds its own due", async () => {
    const repo = makeRepoWithLines();
    const res = await buildController({ bypass: true, repo }).register(
      postReq("/payments", {
        ...validRegisterBody,
        amount: 700,
        items: [{ saleItemId: LINE_A, amount: 700 }],
      })
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("PaymentExceedsLineDueAmount");
    expect(body.saleItemId).toBe(LINE_A);
  });

  it("returns 400 PaymentItemsAmountMismatch when items sum != amount", async () => {
    const repo = makeRepoWithLines();
    const res = await buildController({ bypass: true, repo }).register(
      postReq("/payments", {
        ...validRegisterBody,
        amount: 300,
        items: [{ saleItemId: LINE_A, amount: 200 }],
      })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("PaymentItemsAmountMismatch");
  });

  it("returns 400 SaleItemNotFound when saleItemId is foreign to the sale", async () => {
    const repo = makeRepoWithLines();
    const res = await buildController({ bypass: true, repo }).register(
      postReq("/payments", {
        ...validRegisterBody,
        amount: 100,
        items: [{ saleItemId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", amount: 100 }],
      })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("SaleItemNotFound");
  });

  it("returns 400 on Zod validation when an item has a non-uuid saleItemId", async () => {
    const repo = makeRepoWithLines();
    const res = await buildController({ bypass: true, repo }).register(
      postReq("/payments", {
        ...validRegisterBody,
        amount: 100,
        items: [{ saleItemId: "not-a-uuid", amount: 100 }],
      })
    );
    expect(res.status).toBe(400);
  });
});

describe("PaymentsController — cancel (POST /payments/:id/cancel)", () => {
  async function seedPayment(bypass = true) {
    const repo = makeRepo();
    const controller = buildController({ bypass, repo });
    const registerRes = await controller.register(postReq("/payments", validRegisterBody));
    const { id } = await registerRes.json();
    return { repo, controller, paymentId: id };
  }

  it("returns 200 with cancelled payment on success", async () => {
    const { controller, paymentId } = await seedPayment(true);
    const res = await controller.cancel(
      postReq(`/payments/${paymentId}/cancel`, { reason: "Error del cliente" }),
      paymentId
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("cancelled");
    expect(body.cancellationReason).toBe("Error del cliente");
  });

  it("returns 400 when id is not a UUID", async () => {
    const { controller } = await seedPayment(true);
    const res = await controller.cancel(postReq("/payments/not-uuid/cancel", {}), "not-uuid");
    expect(res.status).toBe(400);
  });

  it("returns 403 when user lacks payments:cancel", async () => {
    const { paymentId } = await seedPayment(true);
    const noPermController = buildController({ bypass: false });
    const res = await noPermController.cancel(postReq(`/payments/${paymentId}/cancel`, {}), paymentId);
    expect(res.status).toBe(403);
  });

  it("returns 404 for nonexistent payment", async () => {
    const res = await buildController({ bypass: true }).cancel(
      postReq(`/payments/${VALID_UUID}/cancel`, {}),
      VALID_UUID
    );
    expect(res.status).toBe(404);
  });

  it("returns 409 PaymentAlreadyCancelled on double cancel", async () => {
    const { controller, paymentId } = await seedPayment(true);
    await controller.cancel(postReq(`/payments/${paymentId}/cancel`, {}), paymentId);
    const res = await controller.cancel(postReq(`/payments/${paymentId}/cancel`, {}), paymentId);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("PaymentAlreadyCancelled");
  });

  it("returns 403 when operator tries to cancel payment of a different branch", async () => {
    // Register a payment (branchId = BRANCH_ID from seeded sale)
    const repo = makeRepo();
    const adminCtl = buildController({ bypass: true, repo });
    const registerRes = await adminCtl.register(postReq("/payments", validRegisterBody));
    const { id: paymentId } = await registerRes.json();

    // Build a controller where operator has payments:cancel but no branches:access_all
    const restrictedAuthz: AuthorizationService = {
      userCan: jest.fn().mockImplementation(async (_userId: string, permission: string) => {
        if (permission === "payments:cancel") return true;
        return false;
      }),
      listUserPermissions: jest.fn().mockResolvedValue([]),
      invalidate: jest.fn(),
      invalidateByRole: jest.fn().mockResolvedValue(undefined),
    };
    const restrictedCtl = new PaymentsController(
      new RegisterPaymentUseCase(repo),
      new CancelPaymentUseCase(repo),
      new ListPaymentsUseCase(repo),
      new GetPaymentUseCase(repo),
      new ListPaymentsBySaleUseCase(repo),
      new GetPaymentHistoryReportUseCase(repo),
      restrictedAuthz,
      new GetTicketSettingsUseCase(new InMemoryTicketSettingsRepository()),
      new RegisterAccountPaymentUseCase(repo),
      new GetCustomerAccountDebtUseCase(repo)
    );

    const res = await restrictedCtl.cancel(
      postReq(`/payments/${paymentId}/cancel`, {}, { "x-user-branch-id": "other-branch" }),
      paymentId
    );
    expect(res.status).toBe(403);
  });
});

describe("PaymentsController — list (GET /payments)", () => {
  it("returns 200 with paginated results", async () => {
    const res = await buildController({ bypass: true }).list(getReq("/payments?pageSize=20&page=1", { "x-user-branch-id": "" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toBeDefined();
    expect(body.total).toBe(0);
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(20);
  });

  it("returns sale breakdown fields on each item (Historia #1)", async () => {
    const repo = makeRepo();
    const controller = buildController({ bypass: true, repo });
    await controller.register(postReq("/payments", validRegisterBody));

    const res = await controller.list(getReq("/payments", { "x-user-branch-id": "" }));
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].saleTotal).toBe("1000.0000");
    expect(body.items[0].salePaidAmount).toBe("300.0000");
    expect(body.items[0].saleDueAmount).toBe("700.0000");
    expect(body.items[0].salePaymentStatus).toBe("partial");
  });

  it("returns 403 when user lacks payments:read", async () => {
    const res = await buildController({ bypass: false }).list(getReq("/payments"));
    expect(res.status).toBe(403);
  });

  it("returns 403 when operator has no branchId and no bypass", async () => {
    const authz: AuthorizationService = {
      userCan: jest.fn().mockImplementation(async (_userId: string, permission: string) => {
        if (permission === "payments:read") return true;
        return false;
      }),
      listUserPermissions: jest.fn().mockResolvedValue([]),
      invalidate: jest.fn(),
      invalidateByRole: jest.fn().mockResolvedValue(undefined),
    };
    const repo = makeRepo();
    const controller = new PaymentsController(
      new RegisterPaymentUseCase(repo),
      new CancelPaymentUseCase(repo),
      new ListPaymentsUseCase(repo),
      new GetPaymentUseCase(repo),
      new ListPaymentsBySaleUseCase(repo),
      new GetPaymentHistoryReportUseCase(repo),
      authz,
      new GetTicketSettingsUseCase(new InMemoryTicketSettingsRepository()),
      new RegisterAccountPaymentUseCase(repo),
      new GetCustomerAccountDebtUseCase(repo)
    );
    const res = await controller.list(getReq("/payments", { "x-user-branch-id": "" }));
    expect(res.status).toBe(403);
  });

  it("returns 400 on invalid pageSize", async () => {
    const res = await buildController({ bypass: true }).list(getReq("/payments?pageSize=999"));
    expect(res.status).toBe(400);
  });
});

describe("PaymentsController — getById (GET /payments/:id)", () => {
  it("returns 200 with payment detail on success", async () => {
    const repo = makeRepo();
    const controller = buildController({ bypass: true, repo });
    const registerRes = await controller.register(postReq("/payments", validRegisterBody));
    const { id } = await registerRes.json();

    const res = await controller.getById(getReq(`/payments/${id}`), id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(id);
    expect(body.sale).toBeDefined();
    expect(body.saleTotal).toBe("1000.0000");
    expect(body.salePaidAmount).toBe("300.0000");
    expect(body.saleDueAmount).toBe("700.0000");
    expect(body.salePaymentStatus).toBe("partial");
  });

  it("returns 400 when id is not a UUID", async () => {
    const res = await buildController({ bypass: true }).getById(getReq("/payments/not-uuid"), "not-uuid");
    expect(res.status).toBe(400);
  });

  it("returns 403 when user lacks payments:read", async () => {
    const res = await buildController({ bypass: false }).getById(getReq(`/payments/${VALID_UUID}`), VALID_UUID);
    expect(res.status).toBe(403);
  });

  it("returns 404 for nonexistent payment", async () => {
    const res = await buildController({ bypass: true }).getById(getReq(`/payments/${VALID_UUID}`), VALID_UUID);
    expect(res.status).toBe(404);
  });
});

describe("PaymentsController — listBySale (GET /sales/:id/payments)", () => {
  it("returns 200 with sale totals and payments list", async () => {
    const repo = makeRepo();
    const controller = buildController({ bypass: true, repo });
    await controller.register(postReq("/payments", validRegisterBody));

    const res = await controller.listBySale(getReq(`/sales/${SALE_ID}/payments`), SALE_ID);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.saleTotal).toBe("1000.0000");
    expect(body.salePaidAmount).toBe("300.0000");
    expect(body.salePaymentStatus).toBe("partial");
    expect(body.saleDueAmount).toBe("700.0000");
  });

  it("returns 400 when saleId is not a UUID", async () => {
    const res = await buildController({ bypass: true }).listBySale(
      getReq("/sales/not-uuid/payments"),
      "not-uuid"
    );
    expect(res.status).toBe(400);
  });

  it("returns 403 when user lacks payments:read", async () => {
    const res = await buildController({ bypass: false }).listBySale(
      getReq(`/sales/${SALE_ID}/payments`),
      SALE_ID
    );
    expect(res.status).toBe(403);
  });

  it("returns 404 when sale does not exist", async () => {
    const res = await buildController({ bypass: true }).listBySale(
      getReq(`/sales/${VALID_UUID}/payments`),
      VALID_UUID
    );
    expect(res.status).toBe(404);
  });
});

describe("PaymentsController — history (GET /payments/history)", () => {
  it("returns 200 JSON with totals and items", async () => {
    const repo = makeRepo();
    const controller = buildController({ bypass: true, repo });
    await controller.register(postReq("/payments", validRegisterBody));

    const res = await controller.history(getReq("/payments/history", { "x-user-branch-id": "", "x-user-email": "admin@test.com" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toBeDefined();
    expect(body.totals).toBeDefined();
    expect(body.totals.completedCount).toBe(1);
    expect(body.totals.totalAmountCompleted).toBe("300.0000");
  });

  it("returns each item with sale breakdown fields (Historia #1)", async () => {
    const repo = makeRepo();
    const controller = buildController({ bypass: true, repo });
    await controller.register(postReq("/payments", validRegisterBody));

    const res = await controller.history(getReq("/payments/history", { "x-user-branch-id": "", "x-user-email": "admin@test.com" }));
    const body = await res.json();
    expect(body.items[0].saleTotal).toBe("1000.0000");
    expect(body.items[0].salePaidAmount).toBe("300.0000");
    expect(body.items[0].saleDueAmount).toBe("700.0000");
    expect(body.items[0].salePaymentStatus).toBe("partial");
  });

  it("includes account payments (saleId=null) in history with null sale fields", async () => {
    const repo = makeRepoWithAccountDebt();
    const controller = buildController({ bypass: true, repo });
    await controller.registerAccount(
      postReq(`/customers/${CUSTOMER_ID}/payments`, { ...validAccountPaymentBody, branchId: BRANCH_ID }),
      CUSTOMER_ID
    );

    const res = await controller.history(getReq("/payments/history", { "x-user-branch-id": "", "x-user-email": "admin@test.com" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].saleId).toBeNull();
    expect(body.items[0].saleFolioCode).toBeNull();
    expect(body.items[0].saleTotal).toBeNull();
    expect(body.items[0].salePaymentStatus).toBeNull();
    expect(body.totals.totalAmountCompleted).toBe("200.0000");
  });

  it("returns 200 with a valid xlsx workbook grouped by ticket (Historia #2)", async () => {
    const repo = makeRepo();
    const controller = buildController({ bypass: true, repo });
    await controller.register(postReq("/payments", validRegisterBody));
    await controller.register(postReq("/payments", { ...validRegisterBody, amount: 200 }));

    const res = await controller.history(
      getReq("/payments/history?format=xlsx", { "x-user-branch-id": "", "x-user-email": "admin@test.com" })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    expect(res.headers.get("Content-Disposition")).toContain(".xlsx");

    const buffer = Buffer.from(await res.arrayBuffer());
    const workbook = XLSX.read(buffer, { type: "buffer" });
    expect(workbook.SheetNames).toContain("Historial de abonos");
    const sheet = workbook.Sheets["Historial de abonos"];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as unknown[][];
    const flat = rows.flat().join(" ");
    expect(flat).toContain("VNT-000001");
    expect(flat).toContain("Total registros");
  });

  it("returns 403 when user lacks payments:report_read", async () => {
    const res = await buildController({ bypass: false }).history(
      getReq("/payments/history", { "x-user-branch-id": "" })
    );
    expect(res.status).toBe(403);
  });

  const historyWithTotal = async (format: "pdf" | "xlsx", total: number) => {
    const repo = new InMemoryPaymentRepository();
    const mockRepo = {
      ...repo,
      findHistory: jest.fn().mockResolvedValue({
        items: [],
        total,
        totalAmountCompleted: 0,
        totalAmountCancelled: 0,
        completedCount: total,
        cancelledCount: 0,
      }),
    } as unknown as InMemoryPaymentRepository;
    const controller = buildController({ bypass: true, repo: mockRepo });
    return controller.history(getReq(`/payments/history?format=${format}`, { "x-user-branch-id": "" }));
  };

  it("returns 409 ReportTooLarge when PDF exceeds the PDF limit, suggesting xlsx", async () => {
    const res = await historyWithTotal("pdf", 2001);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "ReportTooLarge", limit: 2000, format: "pdf", suggestion: "xlsx" });
  });

  it("returns 409 ReportTooLarge for PDF above 10000 without suggestion", async () => {
    const res = await historyWithTotal("pdf", 10001);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "ReportTooLarge", limit: 2000, format: "pdf" });
  });

  it("allows PDF exactly at the PDF limit", async () => {
    const res = await historyWithTotal("pdf", 2000);
    expect(res.status).toBe(200);
  });

  it("keeps xlsx allowed above the PDF limit", async () => {
    const res = await historyWithTotal("xlsx", 2001);
    expect(res.status).toBe(200);
  });

  it("returns 409 ReportTooLarge when xlsx exceeds 10000, without suggestion", async () => {
    const res = await historyWithTotal("xlsx", 10001);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "ReportTooLarge", limit: 10000, format: "xlsx" });
  });

  it("returns 400 on invalid format param", async () => {
    const res = await buildController({ bypass: true }).history(
      getReq("/payments/history?format=xls", { "x-user-branch-id": "" })
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 on invalid pageSize param", async () => {
    const res = await buildController({ bypass: true }).history(
      getReq("/payments/history?pageSize=999", { "x-user-branch-id": "" })
    );
    expect(res.status).toBe(400);
  });
});

function makeRepoWithAccountDebt() {
  const repo = new InMemoryPaymentRepository();
  repo.seedSale({
    id: SALE_ID,
    folioCode: "VNT-000001",
    folioNumber: 1,
    branchId: BRANCH_ID,
    customerId: CUSTOMER_ID,
    total: 300,
    paidAmount: 0,
    paymentStatus: "pending",
    isCredit: true,
    status: "completed",
  });
  // currentBalance=500: $300 de la venta pendiente + $200 sin ticket (accountDebt=200)
  repo.seedCustomer({ id: CUSTOMER_ID, currentBalance: 500, creditLimit: 5000 });
  return repo;
}

const validAccountPaymentBody = {
  paymentMethodId: PM_ID,
  folioId: FOLIO_ID,
  amount: 200,
  notes: null,
};

describe("PaymentsController — getAccountDebt (GET /customers/:id/payments)", () => {
  it("returns currentBalance, pendingSales and accountDebt", async () => {
    const repo = makeRepoWithAccountDebt();
    const res = await buildController({ bypass: true, repo }).getAccountDebt(
      getReq(`/customers/${CUSTOMER_ID}/payments`),
      CUSTOMER_ID
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.currentBalance).toBe("500.0000");
    expect(body.accountDebt).toBe("200.0000");
    expect(body.pendingSales).toHaveLength(1);
    expect(body.pendingSales[0].due).toBe("300.0000");
  });

  it("returns 403 when caller lacks payments:read", async () => {
    const repo = makeRepoWithAccountDebt();
    const res = await buildController({ bypass: false, repo }).getAccountDebt(
      getReq(`/customers/${CUSTOMER_ID}/payments`, { "x-user-branch-id": "" }),
      CUSTOMER_ID
    );
    expect(res.status).toBe(403);
  });
});

describe("PaymentsController — registerAccount (POST /customers/:id/payments)", () => {
  it("returns 201 and decrements currentBalance without touching the pending sale", async () => {
    const repo = makeRepoWithAccountDebt();
    const res = await buildController({ bypass: true, repo }).registerAccount(
      postReq(`/customers/${CUSTOMER_ID}/payments`, { ...validAccountPaymentBody, branchId: BRANCH_ID }),
      CUSTOMER_ID
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.saleId).toBeNull();
    expect(body.sale).toBeNull();
    expect(body.amount).toBe("200.0000");
  });

  it("returns 409 PaymentExceedsAccountDebt when amount exceeds accountDebt", async () => {
    const repo = makeRepoWithAccountDebt();
    const res = await buildController({ bypass: true, repo }).registerAccount(
      postReq(`/customers/${CUSTOMER_ID}/payments`, { ...validAccountPaymentBody, amount: 250, branchId: BRANCH_ID }),
      CUSTOMER_ID
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("PaymentExceedsAccountDebt");
    expect(body.due).toBe("200.0000");
  });

  it("returns 404 CustomerNotFound for an unknown customer", async () => {
    const repo = makeRepoWithAccountDebt();
    const ghostId = "99999999-9999-9999-9999-999999999999";
    const res = await buildController({ bypass: true, repo }).registerAccount(
      postReq(`/customers/${ghostId}/payments`, { ...validAccountPaymentBody, branchId: BRANCH_ID }),
      ghostId
    );
    expect(res.status).toBe(404);
  });

  it("returns 400 CustomerNotAvailableInBranch when the customer belongs to another branch", async () => {
    const repo = makeRepoWithAccountDebt();
    repo.seedCustomer({ id: CUSTOMER_ID, currentBalance: 500, creditLimit: 5000, branchIds: ["otra-sucursal"] });
    const res = await buildController({ bypass: true, repo }).registerAccount(
      postReq(`/customers/${CUSTOMER_ID}/payments`, { ...validAccountPaymentBody, branchId: BRANCH_ID }),
      CUSTOMER_ID
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "CustomerNotAvailableInBranch" });
  });

  it("returns 403 when user lacks payments:create", async () => {
    const repo = makeRepoWithAccountDebt();
    const res = await buildController({ bypass: false, repo }).registerAccount(
      postReq(`/customers/${CUSTOMER_ID}/payments`, validAccountPaymentBody),
      CUSTOMER_ID
    );
    expect(res.status).toBe(403);
  });

  function makeCreateOnlyAuthz(): AuthorizationService {
    return {
      userCan: jest.fn((_userId: string, perm: string) => Promise.resolve(perm === "payments:create")),
      listUserPermissions: jest.fn().mockResolvedValue([]),
      invalidate: jest.fn(),
      invalidateByRole: jest.fn().mockResolvedValue(undefined),
    };
  }

  function buildCreateOnlyController(repo: InMemoryPaymentRepository): PaymentsController {
    return new PaymentsController(
      new RegisterPaymentUseCase(repo),
      new CancelPaymentUseCase(repo),
      new ListPaymentsUseCase(repo),
      new GetPaymentUseCase(repo),
      new ListPaymentsBySaleUseCase(repo),
      new GetPaymentHistoryReportUseCase(repo),
      makeCreateOnlyAuthz(),
      new GetTicketSettingsUseCase(new InMemoryTicketSettingsRepository()),
      new RegisterAccountPaymentUseCase(repo),
      new GetCustomerAccountDebtUseCase(repo)
    );
  }

  it("forces x-user-branch-id when the caller has no bypass and omits branchId in the body", async () => {
    const repo = makeRepoWithAccountDebt();
    const { branchId: _omit, ...bodyWithoutBranch } = validAccountPaymentBody as typeof validAccountPaymentBody & { branchId?: string };
    const res = await buildCreateOnlyController(repo).registerAccount(
      postReq(`/customers/${CUSTOMER_ID}/payments`, bodyWithoutBranch),
      CUSTOMER_ID
    );
    expect(res.status).toBe(201);
  });

  it("rejects a branchId in the body that does not match x-user-branch-id when the caller has no bypass", async () => {
    const repo = makeRepoWithAccountDebt();
    const otherBranchId = "88888888-8888-8888-8888-888888888888";
    const res = await buildCreateOnlyController(repo).registerAccount(
      postReq(`/customers/${CUSTOMER_ID}/payments`, { ...validAccountPaymentBody, branchId: otherBranchId }),
      CUSTOMER_ID
    );
    expect(res.status).toBe(403);
  });

  it("requires branchId in the body when the caller has bypass and none is provided", async () => {
    const repo = makeRepoWithAccountDebt();
    const res = await buildController({ bypass: true, repo }).registerAccount(
      postReq(`/customers/${CUSTOMER_ID}/payments`, validAccountPaymentBody),
      CUSTOMER_ID
    );
    expect(res.status).toBe(400);
  });
});
