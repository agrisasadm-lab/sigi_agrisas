/**
 * Lógica pura (sin I/O) del script `backfill-branch-inventory`: parseo de flags y guardia de entorno.
 * Vive aparte para poder probarla sin conectar a ninguna base.
 */

export const PROD_PROJECT_REF = "cggfhiyxufjdzxzcxugo";
export const DEV_PROJECT_REF = "qzzjpyepggwautckqeex";

export type BackfillMode = "dry-run" | "apply" | "check";
export type BackfillScope = { kind: "all" } | { kind: "branch"; branchId: string };

export interface BackfillOptions {
  mode: BackfillMode;
  scope: BackfillScope;
  allowProd: boolean;
}

export class BackfillUsageError extends Error {}

export const BACKFILL_USAGE = [
  "Uso: npm run backfill:branch-inventory -- (--branch <id> | --all-branches) [--apply | --check] [--allow-prod]",
  "  --branch <id>     limita el backfill a una sucursal activa",
  "  --all-branches    todas las sucursales activas (revisa el dry-run antes: en INVENTORY_SCOPE_MODE=branch la ausencia de fila es intencional)",
  "  --apply           inserta las filas faltantes (sin esto es dry-run: sólo reporta)",
  "  --check           sólo lectura; sale con código 1 si hay pares sucursal×producto sin fila",
  "  --allow-prod      permite correr contra el proyecto PROD (requiere autorización explícita del usuario)",
].join("\n");

export function parseBackfillArgs(argv: readonly string[]): BackfillOptions {
  let branchId: string | null = null;
  let allBranches = false;
  let apply = false;
  let check = false;
  let allowProd = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--all-branches") allBranches = true;
    else if (arg === "--apply") apply = true;
    else if (arg === "--check") check = true;
    else if (arg === "--allow-prod") allowProd = true;
    else if (arg === "--branch" || arg.startsWith("--branch=")) {
      const inline = arg.startsWith("--branch=") ? arg.slice("--branch=".length) : null;
      const value = inline ?? argv[++i];
      if (!value || value.startsWith("--")) throw new BackfillUsageError("--branch requiere un id de sucursal.");
      if (branchId !== null) throw new BackfillUsageError("--branch sólo puede indicarse una vez.");
      branchId = value;
    } else {
      throw new BackfillUsageError(`Argumento desconocido: ${arg}`);
    }
  }

  if (branchId !== null && allBranches) {
    throw new BackfillUsageError("Usa --branch <id> o --all-branches, no ambos.");
  }
  if (branchId === null && !allBranches) {
    throw new BackfillUsageError("Falta el alcance: indica --branch <id> o --all-branches.");
  }
  if (apply && check) {
    throw new BackfillUsageError("--apply y --check son excluyentes.");
  }

  return {
    mode: apply ? "apply" : check ? "check" : "dry-run",
    scope: branchId !== null ? { kind: "branch", branchId } : { kind: "all" },
    allowProd,
  };
}

export type EnvironmentLabel = "PROD" | "dev/test" | "desconocido";

export interface DatabaseTarget {
  hosts: string[];
  environment: EnvironmentLabel;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "desconocido";
  }
}

/** Host(s) destino (nunca usuario ni contraseña) y etiqueta de entorno según el ref del proyecto Supabase. */
export function describeDatabaseTarget(urls: { DATABASE_URL?: string; DIRECT_URL?: string }): DatabaseTarget {
  const present = [urls.DATABASE_URL, urls.DIRECT_URL].filter((u): u is string => Boolean(u));
  const hosts = Array.from(new Set(present.map(hostOf)));
  const environment: EnvironmentLabel = present.some((u) => u.includes(PROD_PROJECT_REF))
    ? "PROD"
    : present.some((u) => u.includes(DEV_PROJECT_REF))
      ? "dev/test"
      : "desconocido";
  return { hosts, environment };
}

/** Lanza si el destino es PROD y no se pasó `--allow-prod`. Debe llamarse antes de cualquier consulta. */
export function assertEnvironmentAllowed(target: DatabaseTarget, allowProd: boolean): void {
  if (target.environment === "PROD" && !allowProd) {
    throw new BackfillUsageError(
      `Destino PROD (${target.hosts.join(", ")}): abortado. Los seeds/backfills en PROD requieren autorización explícita; si la tienes, repite con --allow-prod.`
    );
  }
}
