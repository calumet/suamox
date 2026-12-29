# Publicar los paquetes

Publicar es subir la versión del paquete y mergear. En cada push a `main`, [`push.yml`](../../.github/workflows/push.yml) compila, prueba y publica en [npm](https://www.npmjs.com/org/calumet) las versiones de `@calumet/suamox*` que el registro todavía no tiene.

La versión se sube en el `package.json` del paquete, con la política de [CONTRIBUTING.md](../../CONTRIBUTING.md#versionado-y-publicación). Una versión publicada no se puede sobrescribir.

El job no usa secretos. Se identifica con el token OIDC de GitHub Actions, y npm comprueba que venga del repositorio enlazado al paquete. Ese enlace se llama [publicador de confianza](https://docs.npmjs.com/trusted-publishers/) (_trusted publisher_), y las versiones que salen por ahí llevan el certificado de procedencia (_provenance_).

## Alta de un paquete nuevo

El publicador de confianza solo se puede configurar en un paquete que ya existe, por lo que primero se publica a mano una versión `0.0.0` vacía. Se hace una sola vez por paquete. Hace falta npm 11.15 o posterior, permiso de escritura en la organización `calumet` y el segundo factor activo en la cuenta.

1. Inicia sesión con `npm login`.
2. Reserva el nombre desde una carpeta vacía, con este `package.json`:

   ```json
   {
     "name": "@calumet/suamox-nuevo",
     "version": "0.0.0",
     "repository": { "type": "git", "url": "https://github.com/calumet/suamox.git" }
   }
   ```

   ```bash
   npm publish --access public
   ```

3. Enlaza el paquete con el workflow:

   ```bash
   npm trust github @calumet/suamox-nuevo --repo calumet/suamox --file push.yml --allow-publish
   ```

4. Mergea la primera versión real antes de dos días. npm caduca el enlace si en ese plazo no publica nada con éxito, y entonces hay que borrarlo y crearlo de nuevo.

El `package.json` del paquete lleva `"publishConfig": { "access": "public" }`, porque npm publica como privado todo paquete con scope que no diga lo contrario. También lleva `repository.url`, que tiene que coincidir con este repositorio.

## Comprobar lo publicado

```bash
pnpm view @calumet/suamox version
```

Para ver qué archivos lleva un paquete antes de mergear:

```bash
pnpm --filter @calumet/suamox-cli build
pnpm --filter @calumet/suamox-cli publish --dry-run --no-git-checks
```

## Si el job falla

`ENEEDAUTH` significa que npm no aceptó el token OIDC. El paquete no está dado de alta, el enlace caducó o no coincide con `calumet/suamox` y `push.yml`. npm no valida el enlace al guardarlo, así que un nombre mal escrito solo aparece al publicar.

Corregida la causa, se relanza el job: las versiones que ya salieron se saltan.
