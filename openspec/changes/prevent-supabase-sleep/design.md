## Context

Ver `proposal.md` - Why. El cron existente (`inventory-expiry-notifications`) usa el patrón legacy: `vercel.json` `crons` + ruta pública bajo `app/api/v1/admin/cron/` + `CRON_SECRET` validado con `verifyCronSecret` (timing-safe). Vercel Schedules (sucesor soportado) ofrece un target `function`: la función declara `experimentalTriggers: [{type:"schedule/v1beta"}]` como su único trigger, queda sin URL pública, y sólo el scheduler de Vercel puede invocarla — elimina la necesidad de gestionar un secreto. Confirmado contra la documentación oficial de Vercel (`search_vercel_documentation`) que `functions` en `vercel.json` acepta como key una ruta de App Router (`app/api/.../route.ts`), igual que ya se usa en este repo para `queue/v2beta` — no hace falta un directorio `/api` fuera de `app/`.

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

**D1 — Ubicación: `app/api/v1/admin/cron/database-keepalive/`, método `POST`, envuelto en `handleSchedule` de `@vercel/schedules`.**
Alternativa considerada: archivo suelto en un `/api/` raíz (fuera de `app/`), como en el quickstart genérico de la skill. Se descarta: la documentación oficial confirma que `app/api/.../route.ts` funciona igual como target de `experimentalTriggers`, y mantiene la convención ya establecida en este repo (todo lo de `app/api/v1/admin/cron/` vive junto). El trigger `schedule/v1beta` como único trigger de ese archivo lo vuelve privado — Vercel no expone la ruta pública aunque el archivo esté dentro de `app/`.
**Ajuste durante implementación**: Next.js valida en build qué exports tiene un `route.ts` y rechaza cualquiera que no sea un campo válido de Route (`GET`/`POST`/etc., `dynamic`, `revalidate`, ...) — un `export async function ping(...)` adicional rompe el build (`"ping" is not a valid Route export field"`). Se separó la lógica a un archivo hermano `ping.ts` (sin convención de nombre de Next.js, no se enruta), y `route.ts` queda reducido a `export const POST = handleSchedule(ping)`. No cambia ninguna decisión de fondo, sólo la organización del archivo.

**D2 — Query directa con Prisma, sin capa de dominio/aplicación.**
`prisma.$queryRaw\`SELECT 1\`` ejecutado directamente en el handler (reutilizando el singleton de `src/shared/infrastructure/prisma/client.ts`). No se crea controller/use-case/repositorio — no hay lógica de negocio que aislar, y CLAUDE.md ya usa este mismo criterio de "sin abstracción prematura" para piezas de infraestructura cross-cutting.

**D3 — Un solo schedule declarado una vez en `vercel.json`, Vercel lo separa por ambiente nativamente.**
No se declaran dos entradas distintas en `schedules` — es el mismo schedule, y Vercel mantiene estado (activo/inactivo) independiente por ambiente/branch automáticamente (confirmado en la skill `vercel-schedules`: "Vercel keeps separate schedules for production, each custom environment, and each Preview branch"). Nace activo en Production; para el Preview de `develop` nace inactivo y se habilita una sola vez por fuera del código (`vercel schedules enable database-keepalive --git-branch develop`, sin `--for` para que no caduque) — paso de despliegue, no de código, documentado en `tasks.md`.

**D4 — Cadencia diaria, misma hora que el cron de inventario (`"0 8 * * *"`, UTC).**
Margen de un orden de magnitud frente al umbral de pausado por inactividad de Supabase (~7 días), sin generar invocaciones de más. Alternativa (cada hora) descartada por no aportar nada: el umbral es de días, no de horas.

**D5 — Sin `CRON_SECRET` ni `verifyCronSecret`.**
El target `function` no tiene URL pública — no hay nada que un `Authorization` header necesite proteger. Reutilizar el guard legacy (como se planteó en una iteración anterior del `proposal.md`, antes de confirmar el comportamiento real de Vercel Schedules) habría sido código muerto: ningún caller externo puede alcanzar la función para que el guard dispare.

## Risks / Trade-offs

- [Riesgo] El valor exacto de `schedules.<nombre>.function` en `vercel.json` (ruta de build output, sin `.ts` ni `/route`) no se puede confirmar sin desplegar o correr `vercel build` localmente — la Vercel CLI no está instalada en este entorno. → Mitigación: paso explícito en `tasks.md` de correr `vercel build` e inspeccionar `.vercel/output/functions` antes del primer deploy; si el deploy falla por `SCHEDULE_NAME_CONFLICT` o ruta no encontrada, ajustar el valor y redeployar (no bloquea el resto del cambio).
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
