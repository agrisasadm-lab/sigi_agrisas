/**
 * Mensajes accionables para rechazos de negocio (4xx) al drenar el outbox.
 *
 * Solo se traducen los rechazos que el usuario puede corregir y cuyo texto de dominio llega en inglés.
 * Cualquier otro mensaje pasa intacto: la UI de la cola lo muestra tal cual y `SyncQueuePanel`
 * detecta la cotización vencida buscando "expire" en él.
 */
const PRODUCT_NOT_AVAILABLE = "Product is not available in this branch";

const PRODUCT_NOT_AVAILABLE_ES =
  "Un producto de este documento ya no está disponible en la sucursal (fue inactivado o desasignado). Quítalo del documento y vuelve a intentar.";

export function describeRejection(serverMessage: string): string {
  if (serverMessage === PRODUCT_NOT_AVAILABLE) return PRODUCT_NOT_AVAILABLE_ES;
  return serverMessage;
}
