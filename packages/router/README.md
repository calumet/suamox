# @calumet/suamox-router

Router del cliente de [Suamox](https://github.com/calumet/suamox). Navega entre páginas sin recargar el documento y pide al servidor los datos de cada `loader`.

## Instalación

```bash
pnpm add @calumet/suamox-router
```

## Uso

El router arranca solo, desde la entrada que genera `@calumet/suamox-vite-plugin-pages`. Los enlaces a rutas de la aplicación son `<a>` normales.

`revalidate()` vuelve a ejecutar los loaders de la ruta activa. `useBlocker()` retiene la navegación, por ejemplo con cambios sin guardar:

```tsx
import { useBlocker } from "@calumet/suamox-router";

export function AvisoDeCambios({ sinGuardar }: { sinGuardar: boolean }) {
  const blocker = useBlocker(sinGuardar);
  if (blocker.state !== "blocked") return null;
  return (
    <div role="alertdialog" aria-label="Cambios sin guardar">
      <button onClick={blocker.reset}>Seguir editando</button>
      <button onClick={blocker.proceed}>Salir</button>
    </div>
  );
}
```

La API completa está en la [guía del router](https://github.com/calumet/suamox/blob/main/docs/guias/router.md).

## Licencia

MIT
