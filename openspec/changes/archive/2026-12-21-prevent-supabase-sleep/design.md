## Context

Ver `proposal.md` - Why. El cron existente (`inventory-expiry-notifications`) usa el patrón legacy: `vercel.json` `crons` + ruta pública bajo `app/api/v1/admin/cron/` + `CRON_SECRET` validado con `verifyCronSecret` (timing-safe). Vercel Schedules (sucesor soportado) ofrece un target `function`: la función declara `experimentalTriggers: [{type:"schedule/v1beta"}]` como su único trigger, queda sin URL pública, y sólo el scheduler de Vercel puede invocarla — elimina la necesidad de gestionar un secreto.

**Corrección post-primer-deploy**: la hipótesis inicial (documentada abajo en D1 como descartada) — que `app/api/.../route.ts` funciona igual como target de `experimentalTriggers` dentro de App Router — resultó falsa en la práctica. El primer deploy del PR falló con: `Schedule target function "app/api/v1/admin/cron/database-keepalive/route" does not declare a schedule/v1beta experimental trigger in the build output.` El builder de Next.js (`@vercel/next`) genera su propio `.vc-config.json` por ruta y no propaga la key `functions.experimentalTriggers` de `vercel.json` para rutas de App Router — a diferencia de `maxDuration`, que sí está soportado explícitamente por ese builder. Todos los quickstarts oficiales de Schedules (`schedule/v1beta` y `queue/v2beta`, salvo el que usa el plugin `withDurableHarness` que inyecta el trigger en el build de Next por su cuenta) usan un archivo suelto en `/api/` en la raíz del repo — fuera de `app/`, construido por el builder genérico de Node (`@vercel/node`), que sí honra esa key. Se corrigió moviendo la función a `api/database-keepalive.ts` (ver D1 actualizado).

## Goals / Non-Goals

**Goals:**
- Función privada (sin ruta pública) que ejecute un ping trivial contra Postgres (historia 1 de la tabla).
- Un schedule diario, activo por default en Production y habilitable para el Preview de `develop` (historia 2).
- Cero superficie HTTP nueva, cero secreto nuevo que gestionar.

**Non-Goals:**
- No migrar el cron legacy de inventario a Vercel Schedules — fuera de alcance, no lo pidió nadie.
- No usar la API dinámica de `@vercel/schedules` (`Schedules.create`, etc.) — este es un schedule fijo de la app, no uno por-tenant; el modelo **static** (declarado en `vercel.json`) es el correcto según la guía "Choose static or dynamic".
- No agregar reintentos — un target `function` no se reintenta por diseño de Vercel; aceptado explícitamente en la spec (Scenario "Falla de conexión o query").
- No crear un módulo hexagonal (`src/modules/<x>/`) para esto. Es plomería de infraestructura cross-cutting (mismo nivel que `src/shared/infrastructure/prisma/client.ts`), no una capability de negocio — una sola query `SELECT 1` no justifica puerto + use case + repositorio.

## Decisions

**D1 — Ubicación final: `api/database-keepalive.ts` (raíz del repo, fuera de `app/`), método `POST`, envuelto en `handleSchedule` de `@vercel/schedules`.**
Decisión original (descartada tras el primer deploy fallido, ver nota en Context): `app/api/v1/admin/cron/database-keepalive/route.ts`. Falló en build con `"does not declare a schedule/v1beta experimental trigger in the build output"` — el builder de Next.js no propaga `functions.experimentalTriggers` para rutas de App Router. Se movió a `api/database-keepalive.ts`, construido por el builder genérico de Node, que sí honra esa key (mismo patrón que todos los quickstarts oficiales de Schedules). La lógica de la query queda en `api/_lib/databaseKeepalivePing.ts` (prefijo `_` excluye la carpeta de ser tratada como función por Vercel) para mantenerla testeable sin pasar por `handleSchedule`/`Request`; `api/database-keepalive.ts` queda reducido a `export const POST = handleSchedule(ping)`. El trigger `schedule/v1beta` como único trigger de ese archivo lo vuelve privado — no queda expuesta ninguna URL pública.
**Nota histórica**: durante la primera implementación (bajo `app/api/.../route.ts`) también se encontró que Next.js valida en build qué exports tiene un `route.ts` y rechaza cualquiera que no sea un campo válido de Route — por eso ya existía la separación lógica/handler en dos archivos antes de este movimiento; se conservó esa misma separación al migrar a `api/`.

**D2 — Query directa con Prisma, sin capa de dominio/aplicación.**
`prisma.$queryRaw\`SELECT 1\`` ejecutado directamente en el handler (reutilizando el singleton de `src/shared/infrastructure/prisma/client.ts`). No se crea controller/use-case/repositorio — no hay lógica de negocio que aislar, y CLAUDE.md ya usa este mismo criterio de "sin abstracción prematura" para piezas de infraestructura cross-cutting.

**D3 — Un solo schedule declarado una vez en `vercel.json`, Vercel lo separa por ambiente nativamente.**
No se declaran dos entradas distintas en `schedules` — es el mismo schedule, y Vercel mantiene estado (activo/inactivo) independiente por ambiente/branch automáticamente (confirmado en la skill `vercel-schedules`: "Vercel keeps separate schedules for production, each custom environment, and each Preview branch"). Nace activo en Production; para el Preview de `develop` nace inactivo y se habilita una sola vez por fuera del código (`vercel schedules enable database-keepalive --git-branch develop`, sin `--for` para que no caduque) — paso de despliegue, no de código, documentado en `tasks.md`.

**D4 — Cadencia diaria, misma hora que el cron de inventario (`"0 8 * * *"`, UTC).**
Margen de un orden de magnitud frente al umbral de pausado por inactividad de Supabase (~7 días), sin generar invocaciones de más. Alternativa (cada hora) descartada por no aportar nada: el umbral es de días, no de horas.

**D5 — Sin `CRON_SECRET` ni `verifyCronSecret`.**
El target `function` no tiene URL pública — no hay nada que un `Authorization` header necesite proteger. Reutilizar el guard legacy (como se planteó en una iteración anterior del `proposal.md`, antes de confirmar el comportamiento real de Vercel Schedules) habría sido código muerto: ningún caller externo puede alcanzar la función para que el guard dispare.

## Risks / Trade-offs

- [Riesgo, materializado y corregido] El valor/ubicación de `schedules.<nombre>.function` no se pudo confirmar localmente (sin Vercel CLI autenticada) y la hipótesis inicial (`app/api/.../route.ts`) resultó incorrecta: el primer deploy del PR falló con `"does not declare a schedule/v1beta experimental trigger in the build output"`. Corregido moviendo la función a `api/database-keepalive.ts` (ver D1) tras inspeccionar el log de build fallido vía `mcp__vercel__list_deployment_events` y confirmar contra los quickstarts oficiales que el target `function` para App Router no está soportado por el builder de Next.js. Pendiente: confirmar en el próximo deploy del PR que el build ya no reporta ese error.
- [Riesgo] La habilitación del schedule para el Preview de `develop` es un paso manual, no versionado en git — se puede perder si se resetea el proyecto de Vercel. → Mitigación: queda documentado en `tasks.md` con el comando exacto; re-ejecutar si el schedule aparece inactivo en el dashboard.
- [Riesgo] El umbral real de pausado de Supabase podría no ser exactamente 7 días o cambiar. → Mitigación: la cadencia diaria tiene margen amplio igual aunque el umbral real sea menor (p. ej. 3-4 días).
- [Trade-off] `handleSchedule` no se puede probar con `vercel dev` en este entorno (sin Vercel CLI instalada) → la verificación real de que el schedule corre queda diferida al historial de ejecuciones del dashboard tras el primer deploy, no a un test local end-to-end. Los tests unitarios sólo cubren la lógica de la función (ping OK/error), no la invocación real del scheduler.

## Migration Plan

1. Agregar el route handler + entrada en `vercel.json` (`functions` + `schedules`).
2. `vercel build` local para confirmar la ruta exacta de build output antes de depender de ella en `vercel.json`.
3. Deploy normal (PR → merge a `develop` → promoción a `main`/prod según el flujo ya existente). El schedule queda activo en Production automáticamente al desplegar ahí.
4. Paso manual único, post-deploy a `develop`: `vercel schedules enable database-keepalive --git-branch develop` (habilita sin fecha de expiración).
5. Verificación: revisar `vercel schedules list` / dashboard tras ~24-48h y confirmar ejecuciones exitosas en ambos ambientes.

Rollback: eliminar la entrada de `schedules`/`functions` en `vercel.json` y redeployar — sin estado persistente propio que limpiar (no toca tablas de negocio).
