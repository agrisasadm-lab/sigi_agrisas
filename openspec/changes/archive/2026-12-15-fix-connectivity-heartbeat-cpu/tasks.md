## 1. Tests primero

- [x] 1.1 `tests/unit/ui/_lib/offline/connectivity.test.ts` con timers falsos: la sonda es `HEAD /favicon.ico` con `no-store` y `credentials: "omit"`, sin llamadas a `/api/v1/`
- [x] 1.2 Casos: respuesta 404/5xx → en línea; excepción → sin conexión y notifica
- [x] 1.3 Casos: `document.hidden` no sondea; `visibilitychange` a visible sondea una vez; `reportNetworkSuccess` reciente omite el sondeo
- [x] 1.4 Caso: evento `online` y sonda exitosa notifican la transición (drenado del outbox intacto)

## 2. Implementación

- [x] 2.1 `connectivity.ts`: sonda a `/favicon.ico`, `lastSuccessAt`, guard `document.hidden`, listener `visibilitychange`
- [x] 2.2 `public/favicon.ico` (32×32 desde `public/logo.png`)

## 3. Verificación y entrega

- [x] 3.1 `nvm use` (Node 24.14.1, `.nvmrc`): `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`
- [x] 3.2 Playwright local (build de producción, dev/test): `HEAD /favicon.ico` responde 200 estático; en 2 min no hay `HEAD /api/v1/auth/refresh`; con tráfico de `authFetch` el sondeo se omite y sin él corre cada 30 s; oculta 60 s sin sondeos; al volver a ser visible, 1 sondeo inmediato. Sin probar en navegador: banner offline (cubierto por tests unitarios)
- [x] 3.3 `opsx:verify`
- [x] 3.4 Push y `gh pr create --base develop` (sin merge) — PR #119, mergeado

## Seguimiento fuera del change

Verificación operativa post-deploy, no bloquea el archivo: ≥24 h tras el deploy a producción, comparar invocaciones de funciones y Active CPU con la línea base del informe §10.
