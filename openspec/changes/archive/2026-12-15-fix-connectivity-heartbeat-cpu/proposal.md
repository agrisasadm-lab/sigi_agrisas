## Historia de Usuario

| # | Rol | Tarea | Motivo | Criterios de Aceptación | Criterios de Seguridad |
|---|---|---|---|---|---|
| 1 | Cajero de mostrador (`sales:create`) | Como cajero, quiero que el sondeo de conectividad del modo offline use un recurso estático y se detenga con la pestaña oculta para seguir detectando "conectado pero sin internet" sin gastar invocaciones del servidor | Cada pestaña abierta dispara una función serverless cada 30 s sólo para saber si hay red; es tráfico sin valor de negocio que se paga en producción | - El sondeo es `HEAD /favicon.ico` y no invoca funciones ni middleware<br>- Cualquier respuesta HTTP (aun 404/5xx) cuenta como en línea; una excepción de red cuenta como sin conexión<br>- Con la pestaña oculta (`document.hidden`) no se sondea; al volver a ser visible se sondea una vez de inmediato<br>- Si hubo un éxito de red reportado (`reportNetworkSuccess`) dentro del intervalo, se omite ese sondeo<br>- Un fallo de red (`reportNetworkFailure`) invalida el éxito reciente: el siguiente sondeo no se omite<br>- Los eventos `online`/`offline` y el drenado del outbox al reconectar siguen funcionando igual<br>- Caso límite: si `favicon.ico` faltara, el 404 igual prueba la red (no cambia el estado) | - La sonda no envía credenciales ni cookies (`credentials: "omit"`)<br>- Sin cambios en `PUBLIC_PATHS` ni en el matcher del middleware<br>- La sonda no expone ni transporta datos de usuario<br>- Sin cambios en RBAC ni en branch scoping |

> **Nota INVEST:** una sola historia, independiente y pequeña. No se divide.

## Why

`app/_lib/offline/connectivity.ts` lanza `HEAD /api/v1/auth/refresh` cada 30 s en cada pestaña abierta, incluso oculta. La ruta es una función serverless (responde 405) y además pasa por el middleware. Es la única pieza pendiente del informe local de CPU (§10.3) tras `fix-cpu-pending-issues`: una pestaña de POS abierta toda la jornada genera ~960 invocaciones por turno de 8 h sin aportar nada, y las pestañas ocultas suman igual.

El sondeo sí es necesario: `navigator.onLine` es `true` con Wi-Fi sin internet y el POS decide con él si encola ventas en el outbox. Se mantiene la detección, pero contra un recurso estático servido por el CDN y sólo cuando aporta información.

## What Changes

- Sonda `HEAD /favicon.ico` en lugar de `/api/v1/auth/refresh` (historia 1).
- `public/favicon.ico` nuevo; ya está excluido del matcher del middleware (historia 1).
- Pausa con `document.hidden` y sondeo inmediato al volver a ser visible (historia 1).
- Omite el sondeo si hubo un éxito de red reciente reportado por `authFetch` (historia 1).
- Tests de `connectivity.ts` (hoy sin cobertura propia) (historia 1).

## Capabilities

### New Capabilities

### Modified Capabilities
- `offline-sync`: nuevo requisito sobre cómo se sondea la conectividad (recurso estático, pausa en segundo plano, omisión ante éxito reciente).

## Impact

- Código: `app/_lib/offline/connectivity.ts`; nuevo `public/favicon.ico`; tests en `tests/unit/ui/_lib/offline/`.
- Sin cambios de API, esquema, middleware, RBAC ni dependencias.
- Efecto esperado en producción: de ~1 invocación/30 s/pestaña a 0 invocaciones de función para el sondeo.
