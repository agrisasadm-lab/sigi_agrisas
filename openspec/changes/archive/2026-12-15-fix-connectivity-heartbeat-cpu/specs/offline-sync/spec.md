## ADDED Requirements

### Requirement: Sondeo de conectividad sin invocaciones serverless
El sistema SHALL sondear la conectividad con `HEAD /favicon.ico` (recurso estático excluido del middleware) sin credenciales, y MUST NOT invocar funciones serverless ni el middleware para ello. Cualquier respuesta HTTP SHALL contar como en línea; sólo una excepción de red SHALL contar como sin conexión. El sondeo SHALL pausarse mientras `document.hidden` sea `true`, sondear una vez al volver a ser visible, y omitirse si hubo un éxito de red reportado dentro del intervalo de sondeo.

#### Scenario: La sonda es un recurso estático
- **WHEN** corre el sondeo periódico
- **THEN** la petición es `HEAD /favicon.ico` con `cache: "no-store"` y `credentials: "omit"`, y no se llama a `/api/v1/**`

#### Scenario: Cualquier respuesta cuenta como en línea
- **WHEN** la sonda recibe una respuesta HTTP, incluso 404 o 5xx
- **THEN** el estado pasa a en línea

#### Scenario: Una excepción de red cuenta como sin conexión
- **WHEN** la sonda falla con una excepción de red
- **THEN** el estado pasa a sin conexión y los suscriptores se notifican

#### Scenario: Pestaña oculta no sondea
- **WHEN** vence el intervalo y `document.hidden` es `true`
- **THEN** no se emite ninguna petición de sondeo

#### Scenario: Al volver a ser visible se sondea una vez
- **WHEN** la pestaña pasa de oculta a visible
- **THEN** se emite un sondeo inmediato

#### Scenario: Éxito de red reciente evita el sondeo
- **WHEN** `reportNetworkSuccess` se llamó dentro del último intervalo y vence el sondeo
- **THEN** no se emite petición de sondeo

#### Scenario: Un fallo de red invalida el éxito reciente
- **WHEN** `reportNetworkFailure` se llama después de un éxito reciente y vence el sondeo
- **THEN** el sondeo se emite, para detectar la recuperación sin esperar otro intervalo

#### Scenario: Reconexión sigue drenando el outbox
- **WHEN** el estado pasa de sin conexión a en línea por el evento `online`, la sonda o un éxito de `authFetch`
- **THEN** el motor de sincronización drena el outbox como antes

#### Scenario: La sonda no cambia la superficie pública del middleware
- **WHEN** se revisan `PUBLIC_PATHS` y el matcher
- **THEN** no se agregan rutas ni se modifica el matcher; `/favicon.ico` ya estaba excluido
