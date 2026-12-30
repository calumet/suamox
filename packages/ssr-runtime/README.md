# @calumet/suamox

Runtime de [Suamox](https://github.com/calumet/suamox), un meta-framework de React con SSR, SSG y rutas por sistema de archivos sobre Vite y Hono.

Para empezar un proyecto con todos los paquetes ya conectados:

```bash
pnpm dlx @calumet/suamox-create-app mi-app
```

## Uso

Una página exporta un `loader`, que corre en el servidor, y lee sus datos con `useLoaderData()`:

```tsx
// src/pages/blog/[slug].tsx
import { useLoaderData, type LoaderContext } from "@calumet/suamox";

export async function loader({ params }: LoaderContext) {
  return { slug: params.slug };
}

export default function Post() {
  const { slug } = useLoaderData<typeof loader>();
  return <h1>{slug}</h1>;
}
```

## Documentación

- [Guía de inicio](https://github.com/calumet/suamox/blob/main/docs/guias/getting-started.md)
- [Routing](https://github.com/calumet/suamox/blob/main/docs/guias/routing.md)
- [Data loading](https://github.com/calumet/suamox/blob/main/docs/guias/data-loading.md)
- [Acciones](https://github.com/calumet/suamox/blob/main/docs/guias/actions.md)
- [SSG](https://github.com/calumet/suamox/blob/main/docs/guias/ssg.md)

## Licencia

MIT
