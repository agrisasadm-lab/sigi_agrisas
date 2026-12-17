## ADDED Requirements

### Requirement: Costo de hashing de contraseñas y rehash transparente en login
El sistema SHALL generar todo hash de contraseña nuevo (registro, completar configuración de contraseña, seed) con un costo bcrypt reducido respecto al histórico, para bajar el costo de CPU por operación. Además, en cada login exitoso cuyo hash almacenado tenga un costo mayor al actual, el sistema SHALL rehashear la contraseña en texto plano ya verificada con el costo reducido y persistir el nuevo hash de forma transparente, sin exponer esta operación al usuario ni a la respuesta HTTP. El rehash es de mejor esfuerzo: si la persistencia del nuevo hash falla, el login SHALL completarse igualmente con los tokens correspondientes.

#### Scenario: Login exitoso con hash legacy dispara rehash transparente
- **WHEN** un usuario inicia sesión con la contraseña correcta y su `passwordHash` almacenado fue generado con un costo mayor al actual
- **THEN** el sistema responde 200 con access token y refresh token igual que siempre, y además reemplaza el hash almacenado por uno nuevo generado con el costo reducido, usando la misma contraseña ya verificada

#### Scenario: Login exitoso con hash ya actualizado no rehashea de nuevo
- **WHEN** un usuario inicia sesión con la contraseña correcta y su `passwordHash` almacenado ya fue generado con el costo reducido
- **THEN** el sistema responde 200 con los tokens y no realiza ninguna escritura adicional sobre el hash almacenado

#### Scenario: Un segundo login inmediato tras el rehash sigue funcionando
- **WHEN** un usuario cuyo hash acaba de ser rehasheado por un login previo vuelve a iniciar sesión con la misma contraseña
- **THEN** el sistema verifica correctamente contra el hash ya actualizado y responde 200 con los tokens

#### Scenario: Login con contraseña incorrecta no dispara rehash
- **WHEN** un usuario intenta iniciar sesión con una contraseña incorrecta
- **THEN** el sistema responde 401 con un error genérico y no modifica el hash almacenado, sin importar su costo

#### Scenario: Cuenta sin contraseña establecida no dispara rehash
- **WHEN** se intenta iniciar sesión con el email de una cuenta cuyo `passwordHash` es `null`
- **THEN** el sistema responde 403 `PasswordNotSet` sin comparar ni rehashear ningún hash

#### Scenario: Un fallo al persistir el nuevo hash no bloquea el login
- **WHEN** la contraseña es correcta y el hash requiere rehash, pero la escritura del nuevo hash en el repositorio falla
- **THEN** el sistema responde igualmente 200 con access token y refresh token; el hash almacenado conserva su valor anterior hasta un próximo login exitoso

#### Scenario: Los hashes nuevos nacen con el costo reducido
- **WHEN** se crea un hash de contraseña nuevo a través de registro, de completar configuración de contraseña, o del seed de desarrollo
- **THEN** el hash resultante usa el costo reducido vigente, y un login posterior con ese hash no dispara ningún rehash adicional
