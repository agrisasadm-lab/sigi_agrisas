import { authFetch } from "../../../../_lib/authFetch";
import { requestJson } from "../../../../_lib/http/requestJson";

/** Sucursal de una venta (para acotar el buscador de receptor al precargar una venta por id). Falla en silencio: null. */
export async function getSaleBranchId(saleId: string, fetchImpl = authFetch): Promise<string | null> {
  try {
    const sale = await requestJson<{ branchId?: string | null }>(`/api/v1/admin/sales/${saleId}`, fetchImpl);
    return sale.branchId ?? null;
  } catch {
    return null;
  }
}
