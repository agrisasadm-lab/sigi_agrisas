/**
 * Backfill manual e idempotente de `branch_inventory`: asigna (quantity=0, is_active=true) cada
 * producto activo a cada sucursal activa que aún no tenga fila.
 *
 * Contexto (change fix-branch-product-status-isolation): el catálogo y los gates de venta/cotización
 * ahora filtran SIEMPRE por asignación activa. En despliegues que operaban en modo `general`, los
 * productos sin fila quedarían ocultos y no vendibles. Este script los asigna explícitamente.
 *
 * NO forma parte de `seed:all` ni de la migración: en despliegues que usaban INVENTORY_SCOPE_MODE=branch
 * la AUSENCIA de fila es intencional y este backfill la pisaría. Ejecutar sólo tras revisar el dry-run.
 *
 * Uso:
 *   npm run backfill:branch-inventory            # dry-run (default): sólo reporta conteos, no escribe
 *   npm run backfill:branch-inventory -- --apply # inserta las filas faltantes
 *
 * PROD: prohibido sin autorización explícita del usuario (ver CLAUDE.md, "Ambientes").
 */
import path from "node:path";
import { existsSync } from "node:fs";
import * as dotenv from "dotenv";

const ENV_LOCAL = path.resolve(__dirname, "..", "..", ".env.local");
const ENV_FILE = path.resolve(__dirname, "..", "..", ".env");
if (existsSync(ENV_LOCAL)) {
  dotenv.config({ path: ENV_LOCAL });
} else if (existsSync(ENV_FILE)) {
  dotenv.config({ path: ENV_FILE });
}

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");

  const [{ missing }] = await prisma.$queryRaw<{ missing: bigint }[]>`
    SELECT COUNT(*)::bigint AS missing
    FROM branches b
    CROSS JOIN products p
    WHERE b.is_active = TRUE AND p.is_active = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM branch_inventory bi WHERE bi.branch_id = b.id AND bi.product_id = p.id
      )
  `;
  console.log(`[backfill:branch-inventory] pares (sucursal activa × producto activo) sin fila: ${missing}`);

  if (!apply) {
    console.log("[backfill:branch-inventory] dry-run: no se escribió nada. Usa --apply para insertar.");
    return;
  }

  const inserted = await prisma.$executeRaw`
    INSERT INTO branch_inventory (id, branch_id, product_id, quantity, reserved_quantity, reorder_point, is_active, updated_at)
    SELECT gen_random_uuid()::text, b.id, p.id, 0, 0, 0, TRUE, NOW()
    FROM branches b
    CROSS JOIN products p
    WHERE b.is_active = TRUE AND p.is_active = TRUE
    ON CONFLICT (branch_id, product_id) DO NOTHING
  `;
  console.log(`[backfill:branch-inventory] filas insertadas: ${inserted}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
