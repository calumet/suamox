# Guía de inicio

Guía rápida y actualizada para empezar con Suamox.

## Requisitos

- Node.js 22+ (recomendado 24)
- pnpm 10+
- Token para GitHub Packages (lectura de paquetes)

## 1) Configurar acceso a GitHub Packages

Suamox se publica en `@calumet` dentro de GitHub Packages.

En tu `.npmrc` de usuario (`~/.npmrc`), agrega:

```ini
@calumet:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
always-auth=true
```

## 2) Crear proyecto (recomendado)

```bash
pnpm dlx @calumet/suamox-create-app my-suamox-app
cd my-suamox-app
pnpm install
pnpm run dev
```

Si pnpm muestra advertencias de scripts bloqueados (por ejemplo `esbuild`), ejecuta:

```bash
pnpm approve-builds
```

## 3) Estructura mínima del proyecto

La plantilla genera esto:

```txt
my-suamox-app/
  src/
    styles/
      global.css
    pages/
      root.tsx
      layout.tsx
      index.tsx
  server.ts
  vite.config.ts
```

Las entradas de cliente y de servidor no están porque no las escribe la aplicación: las genera el plugin. Los tipos de los módulos virtuales tampoco, los envía el paquete y se enganchan desde `types` en el `tsconfig.json`.

## 4) Scripts disponibles

```json
{
  "scripts": {
    "dev": "suamox dev",
    "build": "suamox build",
    "build:ssg": "suamox ssg",
    "preview": "suamox preview",
    "typecheck": "tsc --noEmit"
  }
}
```

Qué hace cada script:

- `dev`: desarrollo con SSR.
- `build`: compila cliente + servidor y luego ejecuta SSG.
- `build:ssg`: ejecuta solo SSG (requiere build previo).
- `preview`: arranca en modo producción (`NODE_ENV=production`).

`dev` y `preview` aceptan `--port <n>`. El puerto sale, en ese orden, de `--port`, de `PORT`, del `server.port` de `vite.config.ts` y, si ninguno lo define, del que fije `server.ts` (3000 en la plantilla). Así, varias apps de un monorepo se levantan en paralelo con un puerto por app sin duplicarlo fuera de su config. En desarrollo el HMR viaja por ese mismo puerto: no hace falta fijar `server.hmr.port`, y dos apps no chocan entre sí. Si la app define su propio `server.hmr` con `port` o `server`, o lo apaga, eso manda.

### Variables de entorno

Todos los comandos cargan el `.env` de la aplicación en `process.env` antes de arrancar, así que el servidor, el build y el SSG ven lo mismo. Lo resuelve `loadEnv` de Vite: `.env`, `.env.local`, `.env.[modo]` y `.env.[modo].local`, con modo `development` en `dev` y `production` en los demás.

- Lo que ya trae el entorno manda sobre el archivo: en un despliegue un `.env` olvidado no pisa las variables del sistema.
- Se busca en el `envDir` de `vite.config.ts` (por defecto, la raíz de la app). En un monorepo con el `.env` en la raíz, `envDir: "../.."`.
- Sin prefijo: llega todo, no solo `VITE_*`. Lo que va al cliente sigue siendo solo lo que expone `import.meta.env`.

Si el monorepo comparte un solo `.env` entre apps con contratos distintos, una app puede declarar qué claves no carga en la sección `suamox` de su `vite.config.ts`:

```ts
export default defineConfig({
  envDir: "../..",
  suamox: {
    env: {
      // No cargar las del portal por escuela ni las del legado
      exclude: ["COMA_ESCUELA_*", "COMA_LEGADO_*"],
    },
  },
});
```

Los patrones aceptan `*` como comodín. Recomendación: nombre las variables por familia, con un prefijo por dominio (`COMA_ESCUELA_*`, `COMA_LEGADO_*`), y excluya la familia entera: así también quedan fuera las claves que esa familia sume después. La exclusión solo filtra los archivos: una clave que ya trae el entorno llega igual.

## 5) Flujo recomendado

Desarrollo:

```bash
pnpm run dev
```

Build y preview:

```bash
pnpm run build
pnpm run preview
```

## 6) Siguientes pasos

- [css.md](./css.md): estilos globales, CSS Modules y comportamiento en SSR/SSG.
- [routing.md](./routing.md): convenciones de rutas y layouts.
- [router.md](./router.md): navegación cliente y API de `startRouter`.
- [head.md](./head.md): manejo de metadatos con `<Head>`.
- [data-loading.md](./data-loading.md): `loader`, `getStaticPaths`, `prerender`, `csr`.
- [actions.md](./actions.md): escrituras que corren en el servidor, con `*.actions.ts`.
- [ssr.md](./ssr.md): ciclo SSR en dev y producción.
- [ssg.md](./ssg.md): prerender y salida estática.
- [../operaciones/github-packages-checklist.md](../operaciones/github-packages-checklist.md): publicación y versionado en GitHub Packages.
