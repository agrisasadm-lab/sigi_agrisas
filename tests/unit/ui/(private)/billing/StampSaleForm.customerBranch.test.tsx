/**
 * @jest-environment jsdom
 *
 * Historia 3 (enforce-customer-branch-visibility): el buscador de receptor de "Facturar venta"
 * se acota a la sucursal de la venta elegida, tanto al seleccionarla manualmente como al
 * precargarla por id (/billing/new?saleId=).
 */
import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

jest.mock("next/navigation", () => ({ useRouter: jest.fn(() => ({ push: jest.fn() })) }));

jest.mock("../../../../../app/(private)/billing/_logic/services", () => ({
  stampInvoice: jest.fn(),
  getSaleBranchId: jest.fn(),
}));
jest.mock("../../../../../app/(private)/billing/_logic/hooks/useInvoicePreview", () => ({
  useInvoicePreview: () => ({ data: null, isLoading: false, error: null, load: jest.fn(), reset: jest.fn() }),
}));
jest.mock("../../../../../app/(private)/billing/_blocks/InvoicePreviewModal", () => ({
  InvoicePreviewModal: () => null,
}));
jest.mock("../../../../../app/(private)/pos/_blocks/CustomerQuickAddModal", () => ({
  CustomerQuickAddModal: () => null,
}));
jest.mock("../../../../../app/(private)/pos/_blocks/CustomerPicker", () => ({
  CustomerPicker: ({ branchId }: { branchId: string | null }) => (
    <span data-testid="picker-branch-id">{String(branchId)}</span>
  ),
}));
jest.mock("../../../../../app/(private)/billing/_blocks/SalePickerField", () => ({
  SalePickerField: ({
    onSelect,
  }: {
    onSelect: (id: string, label: string, customerId: string | null, branchId?: string | null) => void;
  }) => (
    <button type="button" onClick={() => onSelect("s-1", "TK-1", "cust-1", "branch-zarioz")}>
      Elegir venta de ZARIOZ
    </button>
  ),
}));

import { getSaleBranchId } from "../../../../../app/(private)/billing/_logic/services";
import { StampSaleForm } from "../../../../../app/(private)/billing/_blocks/StampSaleForm";

const mockGetSaleBranchId = getSaleBranchId as jest.MockedFunction<typeof getSaleBranchId>;

describe("StampSaleForm — buscador de receptor acotado a la sucursal de la venta", () => {
  beforeEach(() => jest.clearAllMocks());

  it("sin venta elegida no se muestra el buscador de receptor", () => {
    render(<StampSaleForm />);
    expect(screen.queryByTestId("picker-branch-id")).not.toBeInTheDocument();
  });

  it("al elegir una venta, el buscador recibe la sucursal de esa venta", () => {
    render(<StampSaleForm />);
    fireEvent.click(screen.getByText("Elegir venta de ZARIOZ"));
    expect(screen.getByTestId("picker-branch-id")).toHaveTextContent("branch-zarioz");
  });

  it("con venta precargada por id, resuelve su sucursal y se la pasa al buscador", async () => {
    mockGetSaleBranchId.mockResolvedValueOnce("branch-pradera");
    render(<StampSaleForm initialSaleId="s-initial" initialSaleLabel="TK-001" />);

    await waitFor(() => expect(screen.getByTestId("picker-branch-id")).toHaveTextContent("branch-pradera"));
    expect(mockGetSaleBranchId).toHaveBeenCalledWith("s-initial");
  });
});
