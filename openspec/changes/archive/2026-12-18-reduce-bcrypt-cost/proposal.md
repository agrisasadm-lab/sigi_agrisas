## Historia de Usuario

| # | Rol | Tarea | Motivo | Criterios de Aceptación | Criterios de Seguridad |
|---|---|---|---|---|---|
| 1 | Cajero/operador/admin (cualquier usuario autenticable) | Como usuario del panel, quiero que mi login siga funcionando igual mientras el sistema reduce internamente el costo de cómputo del hash de mi contraseña, para no notar ningún cambio ni tener que resetear mi contraseña | El hash bcrypt actual (cost 10) quema 90-150ms de CPU por login en Vercel; bajar a cost 8 corta eso a 25-40ms sin pedirle nada al usuario | - Login con contraseña correcta sigue devolviendo access+refresh token igual que hoy, sin importar si el hash guardado es cost 10 (legacy) o cost 8 (nuevo)<br>- Tras un login exitoso con hash legacy cost 10, el hash almacenado se reemplaza por uno cost 8 derivado de la misma contraseña, de forma transparente (sin nuevo endpoint, sin aviso al usuario)<br>- Un segundo login inmediato con la misma contraseña sigue funcionando (verifica contra el hash ya migrado a cost 8)<br>- Login con contraseña incorrecta sigue devolviendo 401 genérico igual que hoy, sin rehashear nada<br>- Cuenta sin password (`passwordHash: null`) sigue devolviendo 403 `PasswordNotSet` sin tocar el flujo de rehash | - El rehash nunca se dispara antes de que `compare` confirme la contraseña correcta (no rehashear con una contraseña no verificada)<br>- Si falla la escritura del nuevo hash (`updatePasswordHash`), el login igual responde 200 con los tokens — el rehash es best-effort, nunca bloquea ni rompe la autenticación<br>- El hash nunca se expone en logs ni en la respuesta HTTP, ni antes ni después del rehash |
| 2 | Desarrollador/mantenedor del panel | Como mantenedor, quiero que los hashes nuevos (registro, completar password, seed) se generen con cost 8 por defecto, para que usuarios nuevos ya nazcan con el costo reducido sin esperar un rehash | Cada hash nuevo a cost 10 es CPU desperdiciada desde el día uno; bajar la constante una sola vez cubre registro, completeSetPassword y el seed sin tocar esos use cases | - `RegisterUseCase`, `CompletePasswordSetupUseCase` y `prisma/seed.ts` generan hashes cost 8 sin cambios propios (heredan la constante de `BcryptPasswordHasher`)<br>- Un hash cost 8 recién creado, al pasar por `needsRehash`, da `false` (no se re-rehashea innecesariamente en el próximo login)<br>- Tests existentes de esos tres flujos siguen en verde sin modificar sus aserciones de negocio, sólo el cost esperado si algún test lo fija explícito | - No se relaja la política de longitud mínima de password (8 caracteres) ni ninguna otra regla de `Password` value object<br>- `needsRehash` sólo compara el cost factor del hash (vía `bcrypt.getRounds`), nunca intenta desencriptar ni loguear el hash |

> **Nota de alcance:** 2 historias independientes. La 1 cubre el comportamiento transparente de login + rehash legacy; la 2 garantiza que todo hash *nuevo* ya nace en cost 8. Ambas se implementan juntas en este change porque comparten el mismo archivo (`BcryptPasswordHasher.ts`) y no tiene sentido entregarlas por separado.

## Why

`docs/INFORME_CPU.md` (§4 P0.5, líneas 120-123) mide `bcrypt.hash`/`bcrypt.compare` a cost 10 en **47ms locales** (≈90-150ms estimado en Vercel) y lo marca como uno de los 4 mayores quemadores de CPU del panel. El propio informe lo marca `🔴 Pendiente` en su registro de implementación (§9.1 línea 256). De las dos alternativas que propone — cost 8 con rehash transparente, o migrar a `bcrypt` nativo (binding C) — se descarta la segunda: `CLAUDE.md` fija `bcryptjs` como decisión de stack explícita (tabla Stack: "Auth | JWT custom (jsonwebtoken + bcryptjs) — NO Supabase Auth SDK"), y un binding nativo añade riesgo de compilación en el build de Vercel sin beneficio claro sobre bajar el cost factor.

El puerto `UserRepository` ya expone `updatePasswordHash(userId, passwordHash): Promise<void>` (sin uso actual fuera de `CompletePasswordSetupUseCase`), lo que permite implementar el rehash perezoso sin tocar el esquema de Prisma ni crear migraciones.

## What Changes

- `PasswordHasher` (puerto): nuevo método `needsRehash(hash: string): boolean`.
- `BcryptPasswordHasher`: `SALT_ROUNDS` baja de `10` a `8`; `needsRehash` compara `bcrypt.getRounds(hash) > SALT_ROUNDS`.
- `LoginUseCase`: tras un `compare` exitoso, si `hasher.needsRehash(user.passwordHash)` es `true`, rehashea el password en texto plano y persiste con `userRepo.updatePasswordHash(user.id, newHash)` — con `await` (no fire-and-forget) y tolerante a fallos (no bloquea la respuesta de login).
- Fakes de `PasswordHasher` en tests de auth: añadir `needsRehash` (default `false`).
- Tests nuevos para `needsRehash` (en `BcryptPasswordHasher`) y para el flujo de rehash transparente (en `LoginUseCase`).
- `docs/INFORME_CPU.md` §9.1: actualizar la fila P0.5 a `🟢 Hecho`.

**Fuera de alcance:** migración masiva de hashes existentes en producción (el rehash es perezoso, por diseño del informe — ocurre en el próximo login exitoso de cada usuario, sin script ni downtime).

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `user-auth`: nuevo requisito sobre el costo de hashing de contraseñas y el rehash transparente en login exitoso.

## Impact

- Código: `src/modules/auth/application/ports/PasswordHasher.ts`, `src/modules/auth/infrastructure/services/BcryptPasswordHasher.ts`, `src/modules/auth/application/use-cases/LoginUseCase.ts`.
- Tests: `tests/unit/modules/auth/infrastructure/services/BcryptPasswordHasher.test.ts` (nuevo o extendido), `tests/unit/modules/auth/application/use-cases/LoginUseCase.test.ts` (extendido), fakes de `PasswordHasher` usados en otros tests de auth.
- Docs: `docs/INFORME_CPU.md` §9.1.
- Sin cambios de esquema, migraciones, URLs, contratos HTTP ni RBAC. **No BREAKING.**
