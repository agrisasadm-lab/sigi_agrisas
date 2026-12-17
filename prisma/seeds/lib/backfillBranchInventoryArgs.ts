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
  allowUnknown: boolean;
}

export class BackfillUsageError extends Error {}

export const BACKFILL_USAGE = [
  "Uso: npm run backfill:branch-inventory -- (--branch <id> | --all-branches) [--apply | --check] [--allow-prod] [--allow-unknown]",
  "  --branch <id>     limita el backfill a una sucursal activa",
  "  --all-branches    todas las sucursales activas (revisa el dry-run antes: en INVENTORY_SCOPE_MODE=branch la ausencia de fila es intencional)",
  "  --apply           inserta las filas faltantes (sin esto es dry-run: sólo reporta)",
  "  --check           sólo lectura; sale con código 1 si hay pares sucursal×producto sin fila",
  "  --allow-prod      permite correr contra el proyecto PROD (requiere autorización explícita del usuario)",
  "  --allow-unknown   permite correr contra un destino que no es dev/test ni PROD",
].join("\n");

export function parseBackfillArgs(argv: readonly string[]): BackfillOptions {
  let branchId: string | null = null;
  let allBranches = false;
  let apply = false;
  let check = false;
  let allowProd = false;
  let allowUnknown = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--all-branches") allBranches = true;
    else if (arg === "--apply") apply = true;
    else if (arg === "--check") check = true;
    else if (arg === "--allow-prod") allowProd = true;
    else if (arg === "--allow-unknown") allowUnknown = true;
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
    allowUnknown,
  };
}

export type EnvironmentLabel = "PROD" | "dev/test" | "desconocido";

export interface DatabaseTarget {
  hosts: string[];
  /** Refs de proyecto Supabase detectados en el usuario del pooler o en el host directo. */
  refs: string[];
  environment: EnvironmentLabel;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "desconocido";
  }
}

function refOf(url: string): string | null {
  try {
    const { username, hostname } = new URL(url);
    const match = /^postgres\.([a-z0-9]{20})$/.exec(username) ?? /^db\.([a-z0-9]{20})\.supabase\./.exec(hostname);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/** Host(s) destino (nunca usuario ni contraseña) y etiqueta de entorno según el ref del proyecto Supabase. */
export function describeDatabaseTarget(urls: { DATABASE_URL?: string; DIRECT_URL?: string }): DatabaseTarget {
  const present = [urls.DATABASE_URL, urls.DIRECT_URL].filter((u): u is string => Boolean(u));
  const hosts = Array.from(new Set(present.map(hostOf)));
  const refs = Array.from(new Set(present.map(refOf).filter((r): r is string => r !== null)));
  // PROD si cualquier URL lo menciona; dev/test sólo si TODAS las URLs presentes son de dev/test.
  const environment: EnvironmentLabel = present.some((u) => u.includes(PROD_PROJECT_REF))
    ? "PROD"
    : present.length > 0 && present.every((u) => u.includes(DEV_PROJECT_REF))
      ? "dev/test"
      : "desconocido";
  return { hosts, refs, environment };
}

/** Lanza si el destino es PROD sin `--allow-prod`, o desconocido sin `--allow-unknown`. Llamar antes de cualquier consulta. */
export function assertEnvironmentAllowed(
  target: DatabaseTarget,
  flags: Pick<BackfillOptions, "allowProd" | "allowUnknown">
): void {
  const hosts = target.hosts.join(", ") || "sin host";
  if (target.environment === "PROD" && !flags.allowProd) {
    throw new BackfillUsageError(
      `Destino PROD (${hosts}): abortado. Los seeds/backfills en PROD requieren autorización explícita; si la tienes, repite con --allow-prod.`
    );
  }
  if (target.environment === "desconocido" && !flags.allowUnknown) {
    throw new BackfillUsageError(
      `Destino desconocido (${hosts}): abortado. No es dev/test ni PROD; si es el destino correcto, repite con --allow-unknown.`
    );
  }
}
