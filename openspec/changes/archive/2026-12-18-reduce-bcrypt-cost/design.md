## Context

Ver `proposal.md` - Why. `BcryptPasswordHasher` (`src/modules/auth/infrastructure/services/BcryptPasswordHasher.ts`) usa `bcryptjs` puro JS con `SALT_ROUNDS = 10`. `LoginUseCase` llama a `hasher.compare(req.password, user.passwordHash)` y, si es válido, emite tokens sin tocar el hash. `UserRepository` ya expone `updatePasswordHash(userId, passwordHash): Promise<void>`, usado hoy sólo por `CompletePasswordSetupUseCase`.

## Goals / Non-Goals

**Goals:**
- Bajar el costo de CPU de login/registro sin romper ningún flujo existente (historia 1 y 2 de la tabla).
- Migrar los hashes legacy (cost 10) a cost 8 sin script de migración ni downtime — perezoso, uno por uno, en su propio próximo login exitoso.

**Non-Goals:**
- No se migra ningún hash fuera del flujo de login (ni admin ni batch).
- No se cambia la librería de hashing (`bcryptjs` se mantiene; se descarta `bcrypt` nativo — ver Decisiones).
- No se cambia la política de longitud mínima de password ni ningún otro value object de `Password`.

## Decisiones

**D1. `cost 8` + rehash perezoso, en vez de `bcrypt` nativo (binding C).**
El informe (`docs/INFORME_CPU.md` §4 P0.5) ofrece ambas opciones. Se descarta el binding nativo porque: (a) `CLAUDE.md` fija `bcryptjs` como decisión de stack explícita y cambiarla es un cambio de dependencia no pedido por el usuario; (b) un binding nativo (`node-gyp`) añade riesgo de build en Vercel sin garantía de mejora sobre simplemente bajar el cost factor; (c) cost 8 ya corta el tiempo medido de 47ms a un estimado de 12-19ms locales (bcrypt es exponencial en el cost factor: cada +1 dobla el tiempo, cada -1 lo divide a la mitad — de cost 10 a cost 8 es ÷4).

**D2. `needsRehash` como método del puerto `PasswordHasher`, no una función utilitaria aparte.**
Mantiene la lógica de "qué hash está desactualizado" encapsulada junto a la implementación bcrypt (que es quien conoce el formato `$2a$<rounds>$...` y expone `bcrypt.getRounds`). El dominio (`LoginUseCase`) sólo pregunta `needsRehash(hash)`, sin saber nada de bcrypt — respeta la regla de capas (use cases reciben ports, nunca implementaciones concretas).

**D3. El rehash ocurre dentro de `LoginUseCase.execute`, con `await`, después de `compare` y antes de generar los tokens.**
Alternativa descartada: disparar el rehash "en segundo plano" sin `await` (fire-and-forget). Se descarta porque en un runtime serverless (Vercel) el proceso puede congelarse o terminar en cuanto la función devuelve la respuesta — una promesa no esperada puede no completarse nunca. El costo extra de esperar el rehash (~12-19ms) es aceptable frente a perder la actualización silenciosamente.

**D4. El fallo de `updatePasswordHash` se captura con `try/catch` dentro de `LoginUseCase` y no se relanza.**
El rehash es una optimización de costo, no una garantía de negocio: un fallo transitorio de escritura no debe convertir un login válido en un error 500. El próximo login exitoso reintenta el rehash automáticamente (es idempotente: vuelve a comparar `needsRehash` contra el hash — que seguirá siendo legacy si la escritura anterior falló).

**D5. `needsRehash` compara con `>` (estrictamente mayor), no `!==`.**
Sólo baja el costo, nunca lo sube. Si alguna vez existiera un hash con cost menor a 8 (no hay ningún caso realista hoy: todos los hashes existentes se crearon con cost 10), no se fuerza a subirlo — evita cualquier sorpresa de que un login "suba" el costo de un hash que un operador pudiera haber fijado deliberadamente más bajo.

## Riesgos / Trade-offs

- **[Riesgo] Un atacante con acceso de lectura a la tabla `users` entre el login y el rehash ve brevemente el hash legacy cost 10.** → Mitigación: no es una ventana nueva — hoy ese hash vive indefinidamente a cost 10; el cambio sólo acorta su vida útil en cada usuario que inicia sesión. No empeora el modelo de amenaza existente.
- **[Riesgo] Doble escritura si dos requests de login concurrentes del mismo usuario disparan el rehash a la vez.** → Mitigación: ambas escrituras producen un hash válido para la misma contraseña (distinto salt, mismo resultado funcional); `updatePasswordHash` es un `UPDATE` simple sin condición de carrera que rompa el login — el peor caso es un hash "gana" sobre el otro, ambos cost 8, ambos válidos. No requiere lock.
- **[Riesgo] Cost 8 es más débil que cost 10 ante fuerza bruta offline.** → Mitigación: aceptado explícitamente por el informe (`docs/INFORME_CPU.md` §4 P0.5) como trade-off CPU/seguridad; cost 8 (`2^8` = 256 iteraciones base) sigue muy por encima del mínimo recomendado históricamente (cost 10 es conservador para este caso de uso, no un mínimo de seguridad crítico). Fuera de alcance de este change discutir el cost factor óptimo — ya fue decidido en el informe.

## Migration Plan

Sin migración de datos. Despliegue normal (PR a `develop`). El rehash ocurre orgánicamente: cada usuario que hace login después del deploy migra su propio hash. Usuarios inactivos conservan su hash cost 10 indefinidamente (sin impacto funcional, sólo CPU ligeramente mayor en su próximo login eventual). Rollback: revertir el PR no re-sube el cost de los hashes ya migrados a 8 (bcrypt no necesita saber el cost para comparar — `compare` funciona igual con cost 8 u 10), así que un rollback es seguro sin reconciliación de datos.
