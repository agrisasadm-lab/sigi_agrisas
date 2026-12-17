import {
  BackfillUsageError,
  DEV_PROJECT_REF,
  PROD_PROJECT_REF,
  assertEnvironmentAllowed,
  describeDatabaseTarget,
  parseBackfillArgs,
} from "../../../../prisma/seeds/lib/backfillBranchInventoryArgs";

describe("parseBackfillArgs", () => {
  it("sin alcance falla (también en dry-run)", () => {
    expect(() => parseBackfillArgs([])).toThrow(BackfillUsageError);
    expect(() => parseBackfillArgs(["--apply"])).toThrow(/alcance/);
    expect(() => parseBackfillArgs(["--check"])).toThrow(/alcance/);
  });

  it("--all-branches sin más es dry-run", () => {
    expect(parseBackfillArgs(["--all-branches"])).toEqual({
      mode: "dry-run",
      scope: { kind: "all" },
      allowProd: false,
      allowUnknown: false,
    });
  });

  it("--branch <id> y --branch=<id> acotan a una sucursal", () => {
    expect(parseBackfillArgs(["--branch", "b-1", "--apply"])).toEqual({
      mode: "apply",
      scope: { kind: "branch", branchId: "b-1" },
      allowProd: false,
      allowUnknown: false,
    });
    expect(parseBackfillArgs(["--branch=b-2", "--check"]).scope).toEqual({ kind: "branch", branchId: "b-2" });
  });

  it("--branch sin valor o con otro flag como valor falla", () => {
    expect(() => parseBackfillArgs(["--branch"])).toThrow(/requiere/);
    expect(() => parseBackfillArgs(["--branch", "--apply"])).toThrow(/requiere/);
  });

  it("--branch y --all-branches a la vez falla", () => {
    expect(() => parseBackfillArgs(["--branch", "b-1", "--all-branches"])).toThrow(/no ambos/);
  });

  it("--apply y --check son excluyentes", () => {
    expect(() => parseBackfillArgs(["--all-branches", "--apply", "--check"])).toThrow(/excluyentes/);
  });

  it("rechaza argumentos desconocidos", () => {
    expect(() => parseBackfillArgs(["--all-branches", "--force"])).toThrow(/desconocido/);
  });

  it("--allow-prod y --allow-unknown se reflejan en las opciones", () => {
    expect(parseBackfillArgs(["--all-branches", "--allow-prod"]).allowProd).toBe(true);
    expect(parseBackfillArgs(["--all-branches", "--allow-unknown"]).allowUnknown).toBe(true);
  });
});

describe("describeDatabaseTarget / assertEnvironmentAllowed", () => {
  const prodUrl = `postgresql://postgres.${PROD_PROJECT_REF}:secreto@aws-0-us-east-1.pooler.supabase.com:6543/postgres`;
  const noFlags = { allowProd: false, allowUnknown: false };
  const devDirect = `postgresql://postgres:otro-secreto@db.${DEV_PROJECT_REF}.supabase.co:5432/postgres`;

  it("imprime sólo el hostname: nunca usuario ni contraseña", () => {
    const target = describeDatabaseTarget({ DATABASE_URL: prodUrl, DIRECT_URL: devDirect });
    const printed = JSON.stringify(target);
    expect(printed).not.toContain("secreto");
    expect(printed).not.toContain("otro-secreto");
    expect(target.hosts).toEqual(["aws-0-us-east-1.pooler.supabase.com", `db.${DEV_PROJECT_REF}.supabase.co`]);
  });

  it("detecta PROD si cualquiera de las dos URLs contiene el ref", () => {
    expect(describeDatabaseTarget({ DATABASE_URL: prodUrl }).environment).toBe("PROD");
    expect(describeDatabaseTarget({ DATABASE_URL: devDirect, DIRECT_URL: prodUrl }).environment).toBe("PROD");
    expect(describeDatabaseTarget({ DIRECT_URL: `postgresql://u:p@db.${PROD_PROJECT_REF}.supabase.co:5432/postgres` }).environment).toBe("PROD");
  });

  it("etiqueta dev/test y desconocido", () => {
    expect(describeDatabaseTarget({ DATABASE_URL: devDirect }).environment).toBe("dev/test");
    expect(describeDatabaseTarget({ DATABASE_URL: "postgresql://u:p@localhost:5432/db" }).environment).toBe("desconocido");
    expect(describeDatabaseTarget({}).hosts).toEqual([]);
  });

  it("PROD sin --allow-prod aborta; con el flag pasa", () => {
    const target = describeDatabaseTarget({ DATABASE_URL: prodUrl });
    expect(() => assertEnvironmentAllowed(target, noFlags)).toThrow(/PROD/);
    expect(() => assertEnvironmentAllowed(target, { ...noFlags, allowProd: true })).not.toThrow();
  });

  it("el mensaje de aborto no filtra credenciales", () => {
    const target = describeDatabaseTarget({ DATABASE_URL: prodUrl });
    try {
      assertEnvironmentAllowed(target, noFlags);
      throw new Error("no debió pasar");
    } catch (err) {
      expect((err as Error).message).not.toContain("secreto");
    }
  });

  it("dev/test no requiere flags", () => {
    expect(() => assertEnvironmentAllowed(describeDatabaseTarget({ DATABASE_URL: devDirect }), noFlags)).not.toThrow();
  });

  it("desconocido requiere --allow-unknown; --allow-prod no basta", () => {
    const local = "postgresql://u:p@localhost:5432/db";
    for (const urls of [{}, { DATABASE_URL: local }, { DATABASE_URL: devDirect, DIRECT_URL: local }]) {
      const target = describeDatabaseTarget(urls);
      expect(() => assertEnvironmentAllowed(target, { ...noFlags, allowProd: true })).toThrow(/desconocido/);
      expect(() => assertEnvironmentAllowed(target, { ...noFlags, allowUnknown: true })).not.toThrow();
    }
  });

  it("--allow-unknown no habilita PROD", () => {
    const target = describeDatabaseTarget({ DATABASE_URL: prodUrl });
    expect(() => assertEnvironmentAllowed(target, { ...noFlags, allowUnknown: true })).toThrow(/PROD/);
  });

  it("extrae el ref del usuario del pooler y del host directo, sin credenciales", () => {
    expect(describeDatabaseTarget({ DATABASE_URL: prodUrl, DIRECT_URL: devDirect }).refs).toEqual([
      PROD_PROJECT_REF,
      DEV_PROJECT_REF,
    ]);
    expect(describeDatabaseTarget({ DATABASE_URL: "postgresql://admin:p@localhost:5432/db" }).refs).toEqual([]);
  });
});
