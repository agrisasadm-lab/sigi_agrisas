import { describeRejection } from "../../../../../app/_lib/offline/rejectionMessages";

describe("describeRejection", () => {
  it("traduce el rechazo de producto no disponible en la sucursal a un mensaje accionable", () => {
    const msg = describeRejection("Product is not available in this branch");
    expect(msg).toMatch(/ya no está disponible en la sucursal/i);
    expect(msg).toMatch(/inactivad/i);
    expect(msg).not.toMatch(/Product is not available/);
  });

  it("deja intacto cualquier otro mensaje (p. ej. la detección de cotización vencida depende de 'expire')", () => {
    expect(describeRejection("expiresAt must be in the future")).toBe("expiresAt must be in the future");
    expect(describeRejection("Quote expired")).toBe("Quote expired");
  });
});
