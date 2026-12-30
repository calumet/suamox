# @calumet/suamox-hono-adapter

Servidor de [Suamox](https://github.com/calumet/suamox) sobre [Hono](https://hono.dev). En desarrollo monta Vite como middleware; en producción sirve `dist/` y renderiza cada petición.

## Instalación

```bash
pnpm add @calumet/suamox-hono-adapter hono
```

## Uso

```ts
// server.ts
import { createServer } from "@calumet/suamox-hono-adapter";

await createServer({ port: 3000 });
```

Las opciones y los hooks (`onRequest`, `onBeforeRender`, `onAfterRender`) están en la [guía de SSR](https://github.com/calumet/suamox/blob/main/docs/guias/ssr.md).

## Licencia

MIT
