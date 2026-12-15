-- Estado por sucursal del producto (independiente de products.is_active).
-- Aditiva y no destructiva: las filas existentes quedan activas.
-- NO hace backfill de filas faltantes: la ausencia de fila puede ser intencional
-- (modo INVENTORY_SCOPE_MODE=branch). El backfill es un script manual separado.
ALTER TABLE "branch_inventory" ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true;
