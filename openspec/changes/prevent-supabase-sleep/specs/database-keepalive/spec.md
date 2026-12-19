## Purpose

Mantiene actividad reciente en las bases Supabase de prod y dev/test mediante un ping periódico, para evitar que el proveedor las pause automáticamente por inactividad.

## ADDED Requirements

### Requirement: Función privada ejecuta una query trivial contra la base
El sistema SHALL ejecutar, en una función privada invocable únicamente por el scheduler de Vercel (sin ruta HTTP pública), una query trivial que no mute datos ni dependa de ninguna tabla de negocio.

#### Scenario: Ping exitoso
- **WHEN** el scheduler invoca la función y la base responde
- **THEN** la ejecución termina en éxito y queda registrada con su `pingedAt` en el historial de ejecuciones

#### Scenario: Falla de conexión o query
- **WHEN** el scheduler invoca la función pero la query contra la base falla (p. ej. base inalcanzable)
- **THEN** la ejecución termina en error, queda registrada en el historial, y no se reintenta automáticamente

#### Scenario: Sin superficie pública
- **WHEN** se busca invocar la función desde fuera del scheduler de Vercel (ej. una petición HTTP directa)
- **THEN** no existe ninguna ruta pública ni handler en `app/api/` que la exponga — es inalcanzable desde internet

#### Scenario: La query no depende del modelo de negocio
- **WHEN** la función ejecuta su query de keep-alive
- **THEN** la query SHALL ser independiente de cualquier tabla o modelo de negocio del dominio (no falla ni cambia de comportamiento si esas tablas se renombran o eliminan)

### Requirement: Ejecución programada contra ambos entornos de Supabase
El sistema SHALL programar la ejecución periódica de la función de keep-alive para el ambiente de Production (Supabase prod) y, por separado, para el Preview del branch `develop` (Supabase dev/test), aprovechando que Vercel Schedules mantiene estado independiente por ambiente/branch.

#### Scenario: Activo en producción por default
- **WHEN** se despliega el schedule a Production
- **THEN** queda activo automáticamente con cadencia diaria, sin paso manual adicional

#### Scenario: Requiere habilitación explícita en el Preview de dev/test
- **WHEN** se despliega el mismo schedule al Preview del branch `develop`
- **THEN** nace inactivo (comportamiento default de Vercel Schedules para Preview) y necesita una habilitación explícita por fuera del código (CLI o dashboard) antes de surtir efecto

#### Scenario: Cadencia diaria es suficiente margen
- **WHEN** se evalúa la cadencia configurada contra el umbral de pausado por inactividad de Supabase (~7 días)
- **THEN** la cadencia diaria SHALL dejar margen amplio (al menos un orden de magnitud) sin generar invocaciones innecesarias

#### Scenario: Aislamiento entre ambientes
- **WHEN** corre el schedule de un ambiente (Production o Preview de `develop`)
- **THEN** SHALL ejecutar únicamente contra la base de datos de ese ambiente, sin posibilidad de afectar al otro ambiente — aislamiento nativo de Vercel Schedules por ambiente/branch, sin lógica de enrutamiento propia
