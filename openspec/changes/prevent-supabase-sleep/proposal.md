## Historia de Usuario

| # | Rol | Tarea | Motivo | Criterios de Aceptación | Criterios de Seguridad |
|---|---|---|---|---|---|
| 1 | Proceso de sistema (Vercel Schedules, función privada) | Como proceso de sistema, quiero una función privada (target `function`, no ruta pública) que ejecute una query trivial (`SELECT 1`) contra la base Supabase para mantenerla con actividad reciente y evitar el pausado automático por inactividad | Hoy no existe ningún mecanismo (confirmado: sin cron ni endpoint que toque la DB en ninguna rama) y el proyecto se pausa tras ~7 días sin actividad | - La función corre bien → responde OK y loguea `pingedAt`<br>- Si la query falla (p. ej. DB real ya pausada o inalcanzable) → termina en error, queda registrado en el historial de ejecuciones de Vercel, sin reintento automático (target `function` no reintenta)<br>- Edge case: la query no debe mutar datos ni depender de ninguna tabla de negocio (evita acoplarse a un modelo que luego se borra/renombra) | - Target `function`: sin URL pública, sólo el scheduler de Vercel puede invocarla — no hay superficie HTTP que proteger ni secreto que gestionar<br>- Sin `requirePermission`/RBAC — no es acción de usuario, no pasa por middleware ni rutas de `app/api/`<br>- No se loguea ningún dato de conexión (connection string, host) en éxito ni en error |
| 2 | Proceso de sistema (Vercel Schedules) | Como proceso de sistema, quiero que el ping corra automáticamente contra el ambiente de Production (Supabase prod `cggfhiyxufjdzxzcxugo`) y contra el Preview del branch `develop` (Supabase dev/test `qzzjpyepggwautckqeex`) para que ningún desarrollador encuentre el proyecto de dev pausado y prod no dependa de tráfico real para mantenerse activo | - El schedule queda activo en Production por default (comportamiento estándar de Vercel Schedules al desplegar), cadencia diaria<br>- El mismo schedule, al ser por-ambiente, existe también para el Preview del branch `develop` pero nace inactivo (default de Vercel) — requiere habilitarlo explícitamente una vez (`vercel schedules enable ... --git-branch develop`), documentado como paso de despliegue, no automatizable desde el código<br>- Cadencia diaria es suficiente margen frente al umbral de ~7 días de Supabase, sin gastar invocaciones de más<br>- Vercel aísla los schedules por ambiente/branch de forma nativa (no hay URL que gestionar ni riesgo de pegarle al ambiente equivocado, a diferencia del diseño original con `path`+`CRON_SECRET`) | - Al ser target `function`, ninguno de los dos schedules expone una ruta pública — se elimina por completo el riesgo que tenía la alternativa `path` (URL pública + `CRON_SECRET` estático)<br>- Sin cambios a RBAC, branch scoping ni rutas públicas del middleware — esta función no pasa por `app/api/` |

## Why

El proyecto Supabase de dev/test (`qzzjpyepggwautckqeex`) se pausa por el free tier tras ~7 días sin actividad en la base, y hoy no hay ningún mecanismo que genere esa actividad entre sesiones de trabajo — se confirmó revisando `vercel.json`, todas las ramas remotas y el historial de commits: el único cron existente (`inventory-expiry-notifications`) es de negocio, no toca este problema, y `/api/v1/health` es un health-check estático que nunca llega a Prisma. El mismo riesgo, aunque menor, aplica a prod (`cggfhiyxufjdzxzcxugo`) si el tráfico real cae por debajo del umbral de actividad de Supabase.

Vercel Schedules (sucesor soportado de los `crons` legacy de `vercel.json`) resuelve esto mejor que replicar el patrón del cron existente: con target `function` la función no tiene URL pública, así que no hace falta gestionar ningún secreto ni exponer superficie HTTP nueva, y Vercel mantiene schedules separados por ambiente (producción, cada Preview por branch) de forma nativa.

## What Changes

- Nueva función privada (target `function`, trigger `schedule/v1beta` vía `@vercel/schedules`' `handleSchedule`) que ejecuta `SELECT 1` vía Prisma — sin ruta pública, sin guard de secreto, invocable únicamente por el scheduler de Vercel.
- `vercel.json` (`schedules`): un schedule con cadencia diaria, activo por default en Production; el mismo schedule existe para el Preview del branch `develop` pero nace inactivo — se habilita una vez con `vercel schedules enable ... --git-branch develop` (paso de despliegue manual, documentado en `tasks.md`, no en código).
- Tests unitarios de la función (ping OK, falla de query sin reintento, query no acoplada a tablas de negocio).

## Capabilities

### New Capabilities
- `database-keepalive`: función programada (Vercel Schedules) que mantiene con actividad reciente las bases Supabase de prod y dev/test para evitar el pausado automático por inactividad.

### Modified Capabilities
(ninguna — no se toca comportamiento de ninguna capability existente)

## Impact

- Código nuevo: función de keep-alive (ubicación exacta a confirmar en `design.md` según convención de Build Output de `@vercel/schedules`), tests unitarios.
- Config: `vercel.json` — nueva entrada en `schedules` con trigger `function`.
- Dependencia nueva: `@vercel/schedules` (paquete first-party de Vercel).
- Paso de despliegue manual (una sola vez): habilitar el schedule para el Preview de `develop`.
- Sin cambios a Prisma schema, RBAC, branch scoping, rutas de `app/api/` ni `CRON_SECRET`.
