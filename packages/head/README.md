# @calumet/suamox-head

Metadatos del documento para [Suamox](https://github.com/calumet/suamox). En el servidor recoge lo que declara cada `<Head>` y lo escribe en el HTML; en el cliente lo mantiene al día durante la navegación.

## Instalación

```bash
pnpm add @calumet/suamox-head
```

## Uso

```tsx
import { Head } from "@calumet/suamox-head";

export default function HomePage() {
  return (
    <>
      <Head lang="es">
        <title>Inicio</title>
        <meta name="description" content="Página principal" />
      </Head>
      <h1>Hola</h1>
    </>
  );
}
```

La prop `lang` fija el idioma de `<html>`, que vale `en` por defecto. El resto está en la [guía de Head](https://github.com/calumet/suamox/blob/main/docs/guias/head.md).

## Licencia

MIT
