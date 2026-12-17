/**
 * Backfill manual e idempotente de `branch_inventory`: asigna (quantity=0, is_active=true) cada
 * producto activo a las sucursales activas del alcance indicado que aún no tengan fila.
 *
 * Contexto (change fix-branch-product-status-isolation): el catálogo y los gates de venta/cotización
 * ahora filtran SIEMPRE por asignación activa. En despliegues que operaban en modo `general`, los
 * productos sin fila quedarían ocultos y no vendibles. Este script los asigna explícitamente.
 * Es un paso OBLIGATORIO del deploy de la migración `20261214000001_add_branch_inventory_is_active`
 * en entornos en modo `general` (ver openspec/specs/inventory-api, "Backfill de asignaciones...").
 *
 * NO forma parte de `seed:all` ni de la migración: en despliegues que usaban INVENTORY_SCOPE_MODE=branch
 * la AUSENCIA de fila es intencional y este backfill la pisaría. Ejecutar sólo tras revisar el dry-run.
 *
 * Uso (el alcance es obligatorio, también en dry-run):
 *   npm run backfill:branch-inventory -- --all-branches            # dry-run: sólo reporta conteos
 *   npm run backfill:branch-inventory -- --branch <id>             # dry-run acotado a una sucursal
 *   npm run backfill:branch-inventory -- --all-branches --apply    # inserta las filas faltantes
 *   npm run backfill:branch-inventory -- --all-branches --check    # sólo lectura; exit 1 si faltan filas
 *
 * Siempre imprime host y ref del proyecto destino (sin credenciales). Aborta antes de consultar si
 * DATABASE_URL/DIRECT_URL apuntan a PROD (salvo `--allow-prod`) o a un destino que no es dev/test
 * (salvo `--allow-unknown`).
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

import { Prisma, PrismaClient } from "@prisma/client";
import {
  BACKFILL_USAGE,
  BackfillUsageError,
  assertEnvironmentAllowed,
  describeDatabaseTarget,
  parseBackfillArgs,
} from "./lib/backfillBranchInventoryArgs";

const LOG = "[backfill:branch-inventory]";

async function main(): Promise<void> {
  const options = parseBackfillArgs(process.argv.slice(2));
  const target = describeDatabaseTarget({
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
  });
  console.log(`${LOG} destino: ${target.hosts.join(", ") || "desconocido"} (${target.environment}) | ref: ${target.refs.join(", ") || "desconocido"}`);
  console.log(
    `${LOG} alcance: ${options.scope.kind === "all" ? "todas las sucursales activas" : `sucursal ${options.scope.branchId}`} | modo: ${options.mode}`
  );
  assertEnvironmentAllowed(target, options);

  const prisma = new PrismaClient();
  try {
    const branchFilter =
      options.scope.kind === "branch" ? Prisma.sql`AND b.id = ${options.scope.branchId}` : Prisma.empty;

    if (options.scope.kind === "branch") {
      const found = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM branches WHERE id = ${options.scope.branchId} AND is_active = TRUE
      `;
      if (found.length === 0) {
        throw new BackfillUsageError(`La sucursal ${options.scope.branchId} no existe o no está activa.`);
      }
    }

    const [{ missing }] = await prisma.$queryRaw<{ missing: bigint }[]>`
      SELECT COUNT(*)::bigint AS missing
      FROM branches b
      CROSS JOIN products p
      WHERE b.is_active = TRUE AND p.is_active = TRUE ${branchFilter}
        AND NOT EXISTS (
          SELECT 1 FROM branch_inventory bi WHERE bi.branch_id = b.id AND bi.product_id = p.id
        )
    `;
    console.log(`${LOG} pares (sucursal activa × producto activo) sin fila: ${missing}`);

    if (options.mode === "check") {
      if (missing > BigInt(0)) {
        console.error(`${LOG} check: faltan ${missing} asignaciones. Revisa el dry-run y corre --apply si corresponde.`);
        process.exitCode = 1;
      } else {
        console.log(`${LOG} check: sin faltantes.`);
      }
      return;
    }

    if (options.mode === "dry-run") {
      console.log(`${LOG} dry-run: no se escribió nada. Usa --apply para insertar.`);
      return;
    }

    const inserted = await prisma.$executeRaw`
      INSERT INTO branch_inventory (id, branch_id, product_id, quantity, reserved_quantity, reorder_point, is_active, updated_at)
      SELECT gen_random_uuid()::text, b.id, p.id, 0, 0, 0, TRUE, NOW()
      FROM branches b
      CROSS JOIN products p
      WHERE b.is_active = TRUE AND p.is_active = TRUE ${branchFilter}
      ON CONFLICT (branch_id, product_id) DO NOTHING
    `;
    console.log(`${LOG} filas insertadas: ${inserted}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  if (err instanceof BackfillUsageError) {
    console.error(`${LOG} ${err.message}`);
    console.error(BACKFILL_USAGE);
    process.exitCode = 2;
    return;
  }
  console.error(err);
  process.exitCode = 1;
});
