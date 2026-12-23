/**
 * Guardarraíl de visibilidad de clientes por sucursal (ver openspec/specs/customers-api,
 * requirement "Visibilidad de cliente por sucursal transversal a todos los módulos").
 *
 * Toda consulta masiva a clientes en `src/` (`prisma.customer.findMany/findFirst/count/...` o un
 * `JOIN/FROM customers` en SQL crudo) debe pasar por
 * `src/shared/infrastructure/customers/customerBranchScope.ts`. Si no, esta suite falla.
 *
 * `findUnique` por id NO se escanea: esas lecturas se protegen en el caso de uso/controller.
 *
 * La ALLOWLIST sólo puede encoger: cada entrada lleva su justificación y el test falla si una
 * entrada queda obsoleta (el archivo ya no tiene el patrón o ya usa el helper).
 */
import * as fs from "fs";
import * as path from "path";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SRC_ROOT = path.join(REPO_ROOT, "src");
const HELPER_IMPORT = "shared/infrastructure/customers/customerBranchScope";
const HELPER_FILE = "src/shared/infrastructure/customers/customerBranchScope.ts";

/**
 * `helperExempts`: importar el helper exime la consulta sólo cuando puede componerse con él
 * (where de Prisma). El SQL crudo no puede usar `customerInBranchWhere`, así que siempre exige
 * allowlist con justificación (importar el helper para otra cosa no debe taparlo).
 */
const PATTERNS: Array<{ name: string; regex: RegExp; helperExempts: boolean }> = [
  { name: "prisma.customer.<consulta masiva>", regex: /\.customer\.(findMany|findFirst|findFirstOrThrow|count|aggregate|groupBy)\b/, helperExempts: true },
  { name: "SQL crudo sobre customers", regex: /\b(JOIN|FROM)\s+customers\b/i, helperExempts: false },
];

/** ruta relativa a la raíz del repo -> justificación de por qué no requiere el filtro de sucursal. */
const ALLOWLIST: Record<string, string> = {
  "src/modules/reports/infrastructure/repositories/PrismaSalesByProductRepository.ts":
    "LEFT JOIN customers sólo resuelve el nombre del cliente de ventas ya limitadas por sucursal en el WHERE (s.branch_id).",
  "src/modules/payments/infrastructure/repositories/PrismaPaymentRepository.ts":
    "JOIN customers del historial de abonos sólo resuelve el nombre; las filas ya se limitan por cp.branch_id en el whereClause.",
};

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const rel = (file: string) => path.relative(REPO_ROOT, file).split(path.sep).join("/");

interface Hit { file: string; line: number; pattern: string; exempt: boolean }

function scan(): Hit[] {
  const hits: Hit[] = [];
  for (const file of walk(SRC_ROOT)) {
    const relPath = rel(file);
    if (relPath === HELPER_FILE) continue;
    const content = fs.readFileSync(file, "utf-8");
    const usesHelper = content.includes(HELPER_IMPORT);
    content.split("\n").forEach((text, i) => {
      for (const { name, regex, helperExempts } of PATTERNS) {
        if (regex.test(text)) hits.push({ file: relPath, line: i + 1, pattern: name, exempt: usesHelper && helperExempts });
      }
    });
  }
  return hits;
}

describe("Guardarraíl: consultas a clientes pasan por customerBranchScope", () => {
  const hits = scan();

  it("el escaneo encuentra consultas (sanity: el regex no está roto)", () => {
    expect(hits.length).toBeGreaterThan(0);
  });

  it("ninguna consulta masiva a clientes queda fuera del helper o de la allowlist", () => {
    const offenders = hits
      .filter((h) => !h.exempt && !(h.file in ALLOWLIST))
      .map((h) => `${h.file}:${h.line} — ${h.pattern}`);

    expect(offenders).toEqual([]);
  });

  it("la allowlist no tiene entradas obsoletas (sólo puede encoger)", () => {
    const stale = Object.keys(ALLOWLIST).filter((file) => {
      const fileHits = hits.filter((h) => h.file === file);
      return fileHits.length === 0 || fileHits.every((h) => h.exempt);
    });

    expect(stale).toEqual([]);
  });

  it("cada entrada de la allowlist tiene justificación", () => {
    for (const [file, why] of Object.entries(ALLOWLIST)) {
      expect({ file, why: why.trim().length > 20 }).toEqual({ file, why: true });
    }
  });
});
