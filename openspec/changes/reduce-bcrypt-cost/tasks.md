## 1. Tests primero

- [x] 1.1 `tests/unit/modules/auth/infrastructure/services/BcryptPasswordHasher.test.ts` (nuevo): `needsRehash` devuelve `true` para un hash generado con `bcrypt.hashSync(pw, 10)`, `false` para uno generado con `bcrypt.hashSync(pw, 8)`; `hash()` produce un hash cuyo `bcrypt.getRounds` es `8`; `compare()` sigue validando correctamente contra hashes de ambos costos (10 y 8)
- [x] 1.2 `tests/unit/modules/auth/application/use-cases/LoginUseCase.test.ts` (extender): agregar `needsRehash` al `fakeHasher` existente (default `false`, configurable por test); nuevo caso: login con hash "legacy" (`needsRehash` devuelve `true`) llama a `userRepo.updatePasswordHash(userId, nuevoHash)` tras un `compare` exitoso y antes de devolver los tokens; nuevo caso: login con hash ya actualizado (`needsRehash` devuelve `false`) NO llama a `updatePasswordHash`; nuevo caso: login con contraseña incorrecta no llama a `needsRehash` ni a `updatePasswordHash`; nuevo caso: si `updatePasswordHash` rechaza (mock que lanza), el login igual resuelve con los tokens esperados; reconfirmar que el caso existente de `passwordHash: null` sigue sin invocar `compare` ni `needsRehash`
- [x] 1.3 Actualizar los fakes `PasswordHasher` en `tests/unit/modules/auth/application/use-cases/RegisterUseCase.test.ts` y `tests/unit/modules/auth/application/use-cases/CompletePasswordSetupUseCase.test.ts`: añadir `needsRehash: async () => false` (o síncrono, según firma elegida) para que sigan compilando contra la interfaz extendida — sin cambiar sus aserciones de negocio existentes

## 2. Implementación

- [x] 2.1 `src/modules/auth/application/ports/PasswordHasher.ts`: añadir `needsRehash(hash: string): boolean` a la interfaz
- [x] 2.2 `src/modules/auth/infrastructure/services/BcryptPasswordHasher.ts`: bajar `SALT_ROUNDS` de `10` a `8`; implementar `needsRehash(hash)` con `bcrypt.getRounds(hash) > SALT_ROUNDS`
- [x] 2.3 `src/modules/auth/application/use-cases/LoginUseCase.ts`: tras `compare` exitoso, si `this.hasher.needsRehash(user.passwordHash)` es `true`, calcular `const newHash = await this.hasher.hash(req.password)` y envolver `await this.userRepo.updatePasswordHash(user.id, newHash)` en `try/catch` que sólo loguea el error (`console.error`) sin relanzar — debe ejecutarse antes de generar los tokens (con `await`, nunca fire-and-forget) pero su fallo no debe impedir que la función continúe y devuelva `AuthResponse`

## 3. Verificación y entrega

- [x] 3.1 `nvm use` (Node 24.14.1, `.nvmrc`): `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`
- [x] 3.2 Confirmar en `tests/integration/modules/auth/auth-flow.test.ts` y `tests/integration/modules/auth/register-with-default-role.test.ts` (usan `BcryptPasswordHasher` real) que el flujo completo register→login sigue en verde con el nuevo cost 8
- [x] 3.3 `docs/INFORME_CPU.md` §9.1 (fila P0.5, línea ~256): actualizar a `🟢 Hecho` con nota breve (cost 8 + rehash transparente en login, sin migración masiva) y referencia al change `reduce-bcrypt-cost`
- [x] 3.4 `opsx:verify`
- [x] 3.5 Push y `gh pr create --base develop` (sin merge) — **no archivar** el change (instrucción explícita del usuario: propose → apply → verify únicamente)
