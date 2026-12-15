## Context

`startGlobalListeners()` (`app/_lib/offline/connectivity.ts`) crea un `setInterval` de 30 s por pestaña que hace `HEAD /api/v1/auth/refresh`. Esa ruta es pública pero es una función serverless que responde 405, y `/api/**` pasa por el middleware. Consumidores del estado: `OfflineSyncProvider`, `syncEngine`, `catalogCache`, `authFetch`, POS, Cotizaciones, Inventario, `OfflineBanner`. El service worker sólo intercepta `GET`, así que un `HEAD` llega siempre a la red.

Responde a la historia 1 de `proposal.md`.

## Goals / Non-Goals

**Goals:** 0 invocaciones de función por sondeo; misma detección de "Wi-Fi sin internet"; no sondear en pestañas ocultas ni cuando ya hay evidencia de red.

**Non-Goals:** cambiar el intervalo de 30 s, deduplicar entre pestañas, tocar `catalogCache`/`syncEngine`, middleware, `PUBLIC_PATHS`, producción/fork.

## Decisions

1. **Sonda `HEAD /favicon.ico`.** Es estático (CDN), y el matcher del middleware ya excluye `favicon.ico`, así que no hay función ni Edge. Descartado: `/api/v1/health` (sigue siendo función); `/manifest.json` y `/offline.html` (pasan por el middleware y sin sesión redirigen); sólo `navigator.onLine` (da falsos positivos con Wi-Fi sin internet, rompe el modo offline del POS).
2. **Crear `public/favicon.ico`.** Hoy no existe; un 404 renderizaría la página not-found de Next. Se genera desde `public/logo.png` (32×32). Criterio de seguridad: archivo público sin datos de usuario.
3. **`credentials: "omit"`** en la sonda: no envía cookies; el recurso es público.
4. **Pausa con `document.hidden`** y listener `visibilitychange` que sondea una vez al volver. Los eventos `online`/`offline` siguen activos aun oculta (son gratuitos).
5. **Omitir si hubo éxito reciente:** `reportNetworkSuccess` guarda `lastSuccessAt`; el sondeo se salta si `Date.now() - lastSuccessAt < POLL_INTERVAL_MS`. Una pestaña activa con tráfico real casi nunca sondea.
6. **`reportNetworkFailure` reinicia `lastSuccessAt`:** sin eso, un fallo tras un éxito reciente retrasaría hasta 30 s la detección de la recuperación (hallazgo de `qa-verify`).
7. **Semántica intacta:** cualquier respuesta = en línea; sólo excepción = sin conexión.
8. **Un solo interval** por módulo (ya es así por `started`); se conserva.

## Risks / Trade-offs

- [Un CDN/Service Worker podría responder `favicon.ico` desde caché y dar falso en línea] → `cache: "no-store"`; el SW no intercepta `HEAD`; HEAD con `no-store` va a la red.
- [Un proxy cautivo devuelve 200/302 a todo] → igual que hoy: cualquier respuesta cuenta como en línea; sin regresión.
- [Pestaña oculta tarda hasta el siguiente evento en detectar caída] → `visibilitychange` sondea al volver y `offline` sigue activo; el outbox sólo importa con la pestaña en uso.
- [Se omite el sondeo por un éxito que ya es viejo en la práctica] → ventana limitada a un intervalo (30 s).

## Migration Plan

Sin migraciones. PR contra `develop`; el usuario mergea y verifica en test-dev (Network: ninguna petición a `/api/v1/auth/refresh` desde el sondeo) y decide cuándo pasa a producción. Rollback: revertir el PR.
