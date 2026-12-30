# @calumet/suamox-cli

Comandos de [Suamox](https://github.com/calumet/suamox) para desarrollar, compilar y previsualizar una aplicación.

## Instalación

```bash
pnpm add -D @calumet/suamox-cli
```

## Comandos

| Comando                       | Qué hace                                          |
| ----------------------------- | ------------------------------------------------- |
| `suamox dev [--port <n>]`     | Arranca el servidor de desarrollo con `server.ts` |
| `suamox build`                | Compila el cliente y el servidor, y genera el SSG |
| `suamox ssg`                  | Genera solo el SSG; necesita un build previo      |
| `suamox preview [--port <n>]` | Arranca `server.ts` en modo producción            |

El orden en que se resuelve el puerto y la carga del `.env` están en la [guía de inicio](https://github.com/calumet/suamox/blob/main/docs/guias/getting-started.md).

## Licencia

MIT
