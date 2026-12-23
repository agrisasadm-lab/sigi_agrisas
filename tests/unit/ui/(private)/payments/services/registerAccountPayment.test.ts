/**
 * @jest-environment node
 */
import { registerAccountPayment } from "../../../../../../app/(private)/payments/_logic/services/registerAccountPayment";

const BODY = { paymentMethodId: "pm1", folioId: "f1", amount: 100 } as never;

function mockFetch(status: number, body: unknown): typeof fetch {
  return jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  }) as unknown as typeof fetch;
}

describe("registerAccountPayment — membresía de sucursal", () => {
  it("400 CustomerNotAvailableInBranch → mensaje legible", async () => {
    const fetch = mockFetch(400, { error: "CustomerNotAvailableInBranch" });
    await expect(registerAccountPayment("c1", BODY, fetch)).rejects.toThrow(
      "El cliente no pertenece a la sucursal del abono"
    );
  });
});
