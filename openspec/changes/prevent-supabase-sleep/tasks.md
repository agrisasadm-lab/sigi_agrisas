## 1. Dependencia

- [x] 1.1 Agregar `@vercel/schedules` a `package.json` (`npm install @vercel/schedules@0.1.0`) — aprobado explícitamente por el usuario tras el bloqueo inicial del clasificador de auto mode.

## 2. Función de keep-alive

- [x] 2.1 Crear `app/api/v1/admin/cron/database-keepalive/ping.ts` con la lógica (`prisma.$queryRaw\`SELECT 1\``, log con `executionId`/`scheduledAt`) y `app/api/v1/admin/cron/database-keepalive/route.ts` con `export const POST = handleSchedule(ping)`. Ajuste sobre el plan original: Next.js rechaza el build si `route.ts` exporta algo además de los campos válidos de Route (`"ping" is not a valid Route export field`) — se separó la lógica a `ping.ts` para que `route.ts` sólo reexporte `POST`.
- [x] 2.2 Sin try/catch: el error de la query propaga tal cual, `handleSchedule` lo deja como 500/fallo en el historial de ejecuciones, sin reintento (D5 de `design.md`).
- [x] 2.3 La query es `SELECT 1` literal, sin referencia a ningún modelo de negocio (Scenario "La query no depende del modelo de negocio").

## 3. Configuración de Vercel Schedules

- [x] 3.1 Declarado en `vercel.json`: `functions["app/api/v1/admin/cron/database-keepalive/route.ts"].experimentalTriggers = [{type:"schedule/v1beta"}]`.
- [x] 3.2 Declarado `schedules.database-keepalive = {schedule:"0 8 * * *", function:"app/api/v1/admin/cron/database-keepalive/route"}`.
- [ ] 3.3 `vercel build` local requiere `vercel login` (aprobación interactiva en browser, fuera de alcance de este cambio) — no se pudo correr. Confirmado el valor de 3.2 por analogía con los ejemplos oficiales de Vercel (`search_vercel_documentation`: `functions` usa la ruta fuente con extensión, `schedules.function` la misma ruta sin extensión) — queda para verificar en el primer deploy real (tarea 6.1).

## 4. Tests

- [x] 4.1 Test unitario: ping exitoso no lanza — `tests/unit/app/api/v1/admin/cron/database-keepalive/route.test.ts`, importa `ping` directamente (no pasa por `handleSchedule`/`Request`, evita necesitar mock del wrapper).
- [x] 4.2 Test unitario: falla de la query (mock de Prisma rechazando) propaga el error, no lo traga ni reintenta.
- [x] 4.3 Test unitario: ni `ping.ts` ni `route.ts` importan nada de `src/modules/*`.
- Nota: se agregó `tests/unit/app/**/*.test.ts` al `testMatch` del proyecto "backend" en `jest.config.ts` — no existía ningún glob que cubriera tests directos de archivos bajo `app/api/`.

## 5. Verificación

- [x] 5.1 Node 24: `npm test` (615/617 suites, 4688/4702 tests — 2 suites/14 tests skipped, gap ambiental preexistente no relacionado), `npx tsc --noEmit` limpio, `npm run build` OK, `npm run lint` sólo warnings preexistentes.
  - **Corrección incidental**: `npm run lint` fallaba con `Plugin "@next/next" was conflicted...` — causa real: `.eslintrc.json` no tenía `root: true`, así que ESLint subía 3 niveles (este worktree vive bajo `agrisas_panel/.claude/worktrees/...`) y encontraba el `.eslintrc.json` del checkout principal, resolviendo `@next/eslint-plugin-next` desde dos `node_modules` físicamente distintos (misma versión, paths distintos) → conflicto. Se agregó `"root": true` a `.eslintrc.json`. No relacionado al feature, pero bloqueaba la verificación.
- [x] 5.2 `opsx:verify` corrido — ver resultado más abajo en el reporte de apply.

## 6. Despliegue (manual, fuera de código)

- [ ] 6.1 Tras el primer deploy a Production: confirmar en el dashboard de Vercel (o `vercel schedules list`) que `database-keepalive` quedó activo automáticamente.
- [ ] 6.2 Tras el primer deploy que toque `develop`: correr `vercel schedules enable database-keepalive --git-branch develop` (sin `--for`, para que no caduque) — paso manual, no versionado, documentarlo en la PR.
- [ ] 6.3 A las 24-48h: revisar el historial de ejecuciones de ambos ambientes y confirmar que corrieron sin error.
