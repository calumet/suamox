# Changelog

## 0.28.1 (2026-12-29)

### Publicación en npm

Los paquetes salen en [npm](https://www.npmjs.com/org/calumet) y dejan de publicarse en GitHub Packages. Se instalan sin token ni `.npmrc`. El código es el mismo, y lo ya publicado en GitHub Packages sigue disponible ahí. Para pasar un proyecto, los pasos están en la [guía de inicio](docs/guias/getting-started.md#migrar-un-proyecto-desde-github-packages).

`create-app` deja de generar el `.npmrc` que apuntaba a GitHub Packages y de pedir el token al terminar.

### Packages

| Paquete                      | Version anterior | Nueva version |
| ---------------------------- | ---------------- | ------------- |
| `@calumet/suamox-create-app` | 0.5.11           | 0.5.12        |

## 0.28.0 (2026-12-17)

### Features

- **Varias apps del mismo monorepo pueden correr en desarrollo a la vez.** El adaptador de Hono engancha el WebSocket de HMR al servidor HTTP de cada app, así que el HMR viaja por el puerto de la app (`3000`, `3001`, …) en vez de abrir el puerto fijo `24678` de Vite, donde la segunda app chocaba. Ya no hace falta derivar un `server.hmr.port` por app en `vite.config.ts`; si la app define el suyo (con `port` o `server`) o apaga el HMR, eso se respeta.
- **`suamox dev` y `suamox preview` aceptan `--port <n>`.** El puerto sale, en ese orden, de `--port`, de `PORT`, del `server.port` de `vite.config.ts` y del valor por defecto de `server.ts`. Una app puede fijar su puerto en su config de Vite sin mutar `process.env.PORT` como efecto secundario ni duplicarlo en `server.ts`.
- **Una app puede excluir claves del `.env` compartido.** Con `suamox.env.exclude` en `vite.config.ts` (nombres exactos o globs), una app de un monorepo no carga las claves de otra. Recomendación para quien implemente: nombre las variables por familia (`COMA_ESCUELA_*`, `COMA_LEGADO_*`) y excluya la familia entera, así también quedan fuera las claves que esa familia sume después. La exclusión solo filtra el archivo; el entorno del proceso nunca se toca. El tipo de la sección lo envía `@calumet/suamox-vite-plugin-pages`.

### Correcciones

- **Una URL con codificación inválida respondía 500.** El matcher decodificaba el path entero y, al fallar, casaba la ruta dinámica con el segmento tal cual vino (`/foo/Ca%F1o/bar` entregaba `slug = "Ca%F1o"`), y el 500 llegaba cuando algo decodificaba ese parámetro. Ahora cada segmento se decodifica por separado y un segmento que no es UTF-8 válido no casa con ninguna ruta, ni con un catch-all: la respuesta es el 404, sin correr loaders ni pasar por el manejo de errores. Como efecto lateral, un `%2F` ya no parte un parámetro en dos segmentos: `/blog/a%2Fb` casa con `/blog/:slug` y entrega `slug = "a/b"`.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.13.0           | 0.14.0        |
| `@calumet/suamox-cli`               | 0.4.2            | 0.5.0         |
| `@calumet/suamox-create-app`        | 0.5.10           | 0.5.11        |
| `@calumet/suamox-hono-adapter`      | 0.14.0           | 0.15.0        |
| `@calumet/suamox-router`            | 0.15.0           | 0.15.1        |
| `@calumet/suamox-vite-plugin-pages` | 0.18.0           | 0.19.0        |

`@calumet/suamox-router` se republica sin cambios para que su peer acepte `@calumet/suamox` 0.14. `@calumet/suamox-vite-plugin-pages` suma el tipo de la sección `suamox` de `vite.config.ts`.

## 0.27.0 (2026-12-14)

### Features

- **`useBlocker()` retiene la navegación interna.** Con un formulario sin guardar, la aplicación puede preguntar antes de salir con su propio diálogo: `useBlocker(shouldBlock)` acepta un booleano o `({ from, to }) => boolean` y devuelve `{ state, to, proceed, reset }`. Retiene los enlaces que intercepta el router y `router.navigate()`. Con la Navigation API (Chrome 102, Firefox 147, Safari 26.2) retiene también atrás y adelante dentro del documento, incluidos los saltos de varias entradas; sin ella los deja pasar. Las cargas completas siguen siendo de `beforeunload`.

### Packages

| Paquete                      | Version anterior | Nueva version |
| ---------------------------- | ---------------- | ------------- |
| `@calumet/suamox-create-app` | 0.5.9            | 0.5.10        |
| `@calumet/suamox-router`     | 0.14.0           | 0.15.0        |

## 0.26.0 (2026-11-03)

### Breaking Changes

- **El build falla si `404.tsx` o `500.tsx` están bajo una carpeta con `middleware.ts` propio.** Estas páginas se pintan en lugar de otra ruta y con el middleware de esa, así que la guardia de su carpeta no corría: los loaders de sus layouts podían ejecutarse para quien esa guardia habría rechazado. El `middleware.ts` de la raíz de `pages/` sí vale, porque lo llevan todas las rutas. En dev solo se avisa.
  - **Impacto:** una app con, por ejemplo, `src/pages/(privado)/404.tsx` y `src/pages/(privado)/middleware.ts` deja de compilar.
  - **Migración:** mueve la página fuera de esa carpeta, por ejemplo a `src/pages/404.tsx`.
- **Una URL sin ruta corre el middleware de la carpeta de `404.tsx`.** Antes solo corría el global, `src/middleware.ts`, y `404.tsx` y sus layouts se pintaban sin la guardia de `src/pages/middleware.ts`: los loaders de esos layouts devolvían sus datos a quien la guardia habría rechazado. Si además fallaba un loader del 404, `500.tsx` se pintaba igual de desprotegida.
  - **Impacto:** un guardia en `src/pages/middleware.ts` ahora también corre en las URLs desconocidas. Si redirige a quien no ha iniciado sesión, esas URLs también redirigen.
  - **Migración:** si el 404 tiene que verse sin sesión, mueve las páginas protegidas y su `middleware.ts` a una carpeta de grupo, como `src/pages/(app)/`, y deja `404.tsx` en la raíz.
- **El SSG falla si una página prerenderizada responde 500.** Antes escribía en disco el HTML del error, y ahora sería el de `500.tsx`, que el servidor sirve con 200 como si fuera la página buena.
  - **Impacto:** un build en el que fallaba un loader o el render de una página `prerender` terminaba bien; ahora termina con un error que nombra la ruta.
  - **Migración:** corrige el loader que falla, o quita `prerender` de esa página si sus datos no están disponibles en el build.

### Features

- **Página de error `500.tsx`.** Si existe `src/pages/500.tsx`, el servidor la pinta con status 500 cuando falla un loader de la página o de sus layouts, o el render. La página va dentro de sus layouts y se hidrata: el adaptador marca la raíz con `data-suamox-error` y el router hidrata esa ruta en lugar de la que casó con la URL. `RenderResult` suma `errorPage`. La página no recibe el error.

### Correcciones

- **El 500 de un loader hidrataba la página que había fallado.** El servidor respondía 500 con su HTML básico, pero con el script del cliente y `__INITIAL_DATA__ = null`. El cliente hidrataba encima la página de la URL con `data` en `null`, React avisaba de un desajuste y la pantalla mostraba la página como si nada hubiera fallado. Ahora el HTML básico de un 500 va sin el script del cliente.
- **`navigate("javascript:...")` ejecutaba el código.** Un destino que no era del mismo origen acababa en `location.assign` sin mirar el protocolo, así que si una app le pasaba a `navigate()` texto del usuario, eso era un XSS. Ahora `navigate()` rechaza los mismos protocolos que las redirecciones de un loader (`javascript:`, `data:`, `blob:`…). El router suma sus primeros tests unitarios.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.12.0           | 0.13.0        |
| `@calumet/suamox-cli`               | 0.4.1            | 0.4.2         |
| `@calumet/suamox-create-app`        | 0.5.8            | 0.5.9         |
| `@calumet/suamox-hono-adapter`      | 0.13.1           | 0.14.0        |
| `@calumet/suamox-router`            | 0.13.2           | 0.14.0        |
| `@calumet/suamox-vite-plugin-pages` | 0.17.3           | 0.18.0        |

`@calumet/suamox-cli` se republica sin cambios para que su peer acepte `@calumet/suamox` 0.13.

## 0.25.5 (2026-11-03)

### Correcciones

- **Un enlace del mismo origen sin ruta propia mostraba el 404 de la aplicación.** El router interceptaba cualquier enlace del mismo origen y, si no casaba con ninguna ruta, pintaba `/404` en el cliente. Con un proxy que sirve parte del origen desde otro backend, como un sistema heredado, el navegador nunca le pedía esa URL al servidor. Ahora el router solo intercepta los enlaces que casan con una ruta, igual que ya hacía con las redirecciones. Los demás los carga el navegador: si no los sirve otro backend, el servidor pinta `/404` con status `404`. Un catch-all en la raíz sigue casando con todo; ahí hace falta el opt-out por enlace.
- **Si `/__data` fallaba al navegar, la dirección cambiaba y la pantalla no.** El router cambiaba la URL antes de pedir los datos y, si la respuesta era un error, lanzaba sin pintar nada: la pantalla se quedaba en la página anterior sin avisar. Ahora recarga la página para que el servidor la pinte. `revalidate()` no cambia: rechaza y deja los datos anteriores.

### Packages

| Paquete                      | Version anterior | Nueva version |
| ---------------------------- | ---------------- | ------------- |
| `@calumet/suamox-create-app` | 0.5.7            | 0.5.8         |
| `@calumet/suamox-router`     | 0.13.1           | 0.13.2        |

## 0.25.4 (2026-10-18)

### Correcciones

- **Con `base`, cada navegación recargaba la página entera.** La entrada del cliente que genera el plugin arrancaba el router con `startRouter({ routes })`, sin el `base`. El router no reconocía las rutas bajo el prefijo y dejaba que el navegador cargara cada enlace como una página nueva. Ahora le pasa el `base` del módulo virtual, como ya decía la guía del router.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-create-app`        | 0.5.6            | 0.5.7         |
| `@calumet/suamox-vite-plugin-pages` | 0.17.2           | 0.17.3        |

## 0.25.3 (2026-10-18)

### Correcciones

- **Una app con `base` no funcionaba en producción.** El servidor de producción tomaba `base` de sus opciones, con `/` por defecto, y no del bundle del servidor: `createServer` nunca se lo pasaba, así que ninguna página bajo el prefijo casaba. Además, el adaptador montaba `/api/*`, `/__data`, `/__actions/:id` y `/assets/*` en la raíz, emitía los scripts y estilos sin el prefijo, y el router pedía `/__data` y `/__actions` en la raíz. Detrás de un proxy que publica la app en una sub-ruta de un dominio compartido, esas peticiones llegaban a otra app. Ahora `createServer` lee `base` del bundle del servidor, como ya hacía dev con la config de Vite; las rutas del framework cuelgan del prefijo en dev y en producción; los assets se emiten y se sirven con él; y el router y las acciones lo anteponen. Fuera del `base` el adaptador responde `404`. Las rutas del `proxy` siguen como las escribe la aplicación. Los `href` del markup siguen siendo responsabilidad de la aplicación (`import.meta.env.BASE_URL`).

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-create-app`        | 0.5.5            | 0.5.6         |
| `@calumet/suamox-hono-adapter`      | 0.13.0           | 0.13.1        |
| `@calumet/suamox-router`            | 0.13.0           | 0.13.1        |
| `@calumet/suamox-vite-plugin-pages` | 0.17.1           | 0.17.2        |

## 0.25.2 (2026-10-14)

### Correcciones

- **Instalar el CLI avisaba de un peer sin cumplir.** El CLI 0.4.0 se publicó cuando `@calumet/suamox` iba por 0.11.x, y `workspace:^` se resuelve al publicar: quedó pidiendo `@calumet/suamox@^0.11.1`, que en `0.x` no admite 0.12.0. pnpm avisaba en cada instalación de una app al día. Se republica con el peer resuelto contra 0.12.0. Al subir la minor de un paquete del que otros dependen por peer, hay que republicar también a esos dependientes.

### Packages

| Paquete                      | Version anterior | Nueva version |
| ---------------------------- | ---------------- | ------------- |
| `@calumet/suamox-cli`        | 0.4.0            | 0.4.1         |
| `@calumet/suamox-create-app` | 0.5.4            | 0.5.5         |

## 0.25.1 (2026-10-09)

### Correcciones

- **Lo que una página importa solo para su `loader` volvía al bundle del navegador.** Desde 0.17.0 el plugin quita los exports de servidor sobre el fuente TS, en `load`, para que no lleguen a los mapas de fuente. Pero al buscar quién usa cada declaración también contaba las posiciones de tipo, así que una página con `PageProps<typeof loader>` o `useLoaderData<typeof loader>()` dejaba vivo el `loader` y, con él, todo lo que importaba. En una app con módulos que leen `process.env` al importarse, eso era configuración del servidor en el cliente y un error en la consola de cada página. Ahora las anotaciones, los argumentos de tipo, `implements` y las declaraciones de tipos e interfaces no cuentan como uso. La página de prueba de stripping del ejemplo usa `PageProps<typeof loader>`, así que el e2e cubre el caso.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-create-app`        | 0.5.3            | 0.5.4         |
| `@calumet/suamox-vite-plugin-pages` | 0.17.0           | 0.17.1        |

## 0.25.0 (2026-10-09)

### Breaking Changes

- **Un `POST` de otro sitio a una página responde `403`.** Con el arreglo de abajo, en producción el middleware y los loaders de una página reciben el cuerpo de un `POST`, como ya pasaba en dev. Un formulario de otro sitio es una petición simple, sin preflight y con la cookie del usuario, así que una página que procesara ese cuerpo quedaba abierta a CSRF. Ahora los métodos que no son `GET` ni `HEAD` a una página exigen la misma revisión de origen que las acciones (`Sec-Fetch-Site: same-origin`, o un `Origin` del mismo host). `GET` y `HEAD` no cambian, y las rutas de API tampoco.

  **Impacto.** Un servicio externo que hace `POST` a una página, como el retorno de una pasarela de pago o un webhook, recibe `403`.

  **Migración.** Ese callback va a una ruta de API (`src/api/`), que no tiene esta revisión porque su contrato es justo recibir peticiones de fuera.

- **En dev, el servidor escucha en `localhost`.** `createServer` ignoraba `hostname` en desarrollo y aceptaba conexiones de toda la red local, cuando Vite por defecto solo escucha en `localhost`. Con las acciones eso dejaba que cualquiera en la misma red ejecutara escrituras con las credenciales de desarrollo. Ahora dev usa `hostname` si se pasa y `localhost` si no.

  **Impacto.** Un dev que se levanta en un contenedor o se abre desde otra máquina deja de responder.

  **Migración.** Pasar la interfaz de forma explícita: `createServer({ hostname: "0.0.0.0" })`.

### Features

- **Acciones: funciones de servidor en `*.actions.ts`.** Una página no tenía dónde correr una escritura en el servidor de Suamox cuando el backend ocupa `/api` en el mismo origen: las rutas de API viven bajo ese prefijo y nginx se las manda al backend, y una ruta de página rehace la petición sin método ni cuerpo. Un BFF que guarda lecturas del backend en memoria no podía escribir e invalidar en el mismo paso. Ahora cada export de un `*.actions.ts` es una acción: se importa desde un componente como cualquier función y corre en el servidor, en `POST /__actions/<id>`, igual que `/__data` es el endpoint de datos del router. El archivo puede vivir fuera de `pages/`, también en un paquete del workspace, y en el bundle del navegador se reemplaza entero por un stub, así que ni su código ni sus imports llegan al cliente.

  ```ts
  // features/portal/ajustes.actions.ts
  export async function guardarTema(valores: TemaRequest): Promise<void> {
    const { request } = getActionContext();
    await backend(request).put("/api/portal/tema", { body: valores });
    await tema.invalidar();
  }
  ```

  El adaptador solo acepta la petición del mismo origen (`Sec-Fetch-Site`, o `Origin` si falta) y corre el middleware global, que recibe en `context.action` qué acción se llama para poder autorizar por acción. El módulo se carga y el cuerpo se lee después del middleware, así que una petición denegada no ejecuta nada de la acción. Los argumentos viajan en JSON, o como un único `FormData`. La respuesta se serializa como la de un loader, un `Response` pasa tal cual salvo las cabeceras `x-suamox-*`, y un estado de fallo llega al cliente como `ActionError`. Una redirección del middleware o de la acción también llega como `ActionError`, con su destino en cabeceras que solo pone el adaptador: `fetch` la seguía en silencio y una escritura denegada por un guardia parecía exitosa. La guía está en [acciones](./docs/guias/actions.md).

  Lo que queda expuesto está acotado en el build:

  - Cada export tiene que ser una función declarada en el archivo. Una constante, una clase o un reexport de otro módulo son error de build: un reexport convertiría en endpoint lo que otro módulo exporta para su uso.
  - Solo son endpoints las acciones cuyo stub quedó en el bundle del navegador. Los stubs son puros, así que un export que nadie importa desaparece con el tree-shaking y no entra en la tabla.
  - El id es un HMAC del archivo y del export con una clave por build, para que no se pueda calcular desde fuera ni deje ver la estructura del código. Con varias réplicas construidas por separado, la clave se fija con `SUAMOX_ACTIONS_KEY`.
  - El nombre se reconoce sin distinguir mayúsculas y con cualquier extensión de módulo: en macOS `../X.Actions` resolvía al mismo archivo sin pasar por el stub. Los de `node_modules` no cuentan salvo con `actionsInDependencies`, porque Redux y NgRx usan el mismo nombre. Un `*.actions.*` dentro de `src/pages` o `src/api` no se toma por ruta.
  - El stub se genera al cargar el módulo y no al transformarlo, porque el bundler toma de `load` el contenido de los mapas de fuente. También se aplica a los workers, a los que Vite no les pasa los plugins de la app, e importar un `*.actions.ts` con `?raw` o `?url` desde el cliente o desde un worker es error de build.

  El build del cliente escribe `dist/.vite/actions.json` y el del servidor lo lee para armar la tabla, porque solo el cliente sabe qué acciones importa la app. En dev la tabla la lleva el plugin según transforma archivos. El plugin 0.17.0 emite stubs que importan `createAction` de `@calumet/suamox-router`, así que necesita el router 0.13.0.

### Correcciones

- **En producción, el middleware recibía un `POST` como un `GET` sin cuerpo.** El adaptador rehacía la petición con la URL validada y solo copiaba las cabeceras, mientras en dev pasaba la petición completa: un middleware que leía el formulario funcionaba en desarrollo y fallaba en silencio al desplegar. Ahora conserva método y cuerpo en páginas, rutas de API y `/__data`, y el handler de una ruta de API recibe la misma petición que vio su middleware, con la URL validada contra `allowedHosts`.

- **Con `build.sourcemap` activado, el `.map` de cada página traía su `loader`.** El plugin quitaba los exports de servidor en `transform`, pero el bundler arma el `sourcesContent` del mapa con lo que devolvió `load`, que era el fuente completo. El `.js` salía limpio y el `.map`, que el adaptador sirve en `/assets/*`, llevaba el `loader`, `getStaticPaths` y lo que importaban. Ahora se quitan en `load`, sobre el fuente TS, y el mapa apunta a ese fuente ya sin ellos.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.11.1           | 0.12.0        |
| `@calumet/suamox-create-app`        | 0.5.2            | 0.5.3         |
| `@calumet/suamox-hono-adapter`      | 0.12.0           | 0.13.0        |
| `@calumet/suamox-router`            | 0.12.0           | 0.13.0        |
| `@calumet/suamox-vite-plugin-pages` | 0.16.1           | 0.17.0        |

## 0.24.1 (2026-10-09)

### Correcciones

- **El build avisaba de `variants` en toda app con `src/reroute.ts` sin ese export.** `variants` es opcional —solo lo usa el SSG para escribir las variantes de lo que prerenderiza—, pero el módulo virtual del servidor lo leía siempre, y rolldown respondía con `IMPORT_IS_UNDEFINED` en cada `suamox build`. Un aviso que sale siempre se acaba ignorando, también el día que señala un export que sí falta. Ahora el plugin mira los exports de `reroute.ts` con el mismo parser de las páginas y solo reexporta `variants` si existe. `reroute` se sigue leyendo siempre: si falta, el aviso es legítimo.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-create-app`        | 0.5.1            | 0.5.2         |
| `@calumet/suamox-vite-plugin-pages` | 0.16.0           | 0.16.1        |

## 0.24.0 (2026-10-08)

### Breaking Changes

- **Se quita el segmento opcional `[[param]]`.** Estaba deprecado desde septiembre. Compilaba a dos rutas, una sin el parámetro y otra con él, y dejaba de funcionar en cuanto la app tenía páginas con parámetro: `[[lang]]/[slug].tsx` generaba `/:lang` y `/:slug`, que casan las mismas URLs. Ahora un `[[...]]` da error al arrancar, y con él se va el canal de avisos del parser, que solo usaba esto: `ParsedRoute` ya no trae `warnings`.

  **Migración.** Saca la página de la carpeta opcional, lee el prefijo de `url`, que llega intacta al loader, y declara el prefijo una vez en `src/reroute.ts` ([guía](./docs/guias/reroute.md)):

  ```diff
  - // src/pages/[[lang]]/ingresar.tsx
  - export function loader({ params }: LoaderContext) {
  -   return { idioma: params.lang ?? "es" };
  - }
  + // src/pages/ingresar.tsx
  + export function loader({ url }: LoaderContext) {
  +   return { idioma: idiomaDe(url) };
  + }
  ```

### Features

- **La CLI carga el `.env` de la aplicación.** Ningún comando lo hacía y Vite solo expone en `import.meta.env` lo que lleva `VITE_`, así que lo que lee el servidor —la URL del backend, el host— no llegaba, y cada app tenía que escribir un cargador para `dev`/`preview` y otro envolviendo `suamox build`. Ahora la CLI lo carga en su propio `process.env` antes de despachar, con `loadEnv` de Vite y sin prefijo: lo heredan los procesos hijos y lo ve `runSsg`, que corre en el mismo proceso. Modo `development` en `dev` y `production` en `build`, `preview` y `ssg`. Lo que ya trae el entorno manda sobre el archivo, y el directorio sale del `envDir` de `vite.config.ts`, para un monorepo con el `.env` en la raíz. `vite` pasa a ser peer de la CLI; ya lo era en la práctica, porque la CLI lo ejecuta.

- **Precarga de fuentes: `suamoxPages({ preloadFonts: /-latin-wght-/ })`.** Una fuente declarada en el CSS no se pide hasta que el navegador lee la hoja, y con `font-display: swap` eso es un salto de tipografía. Con la opción, el HTML de SSR y SSG lleva `<link rel="preload" as="font" crossorigin>` para las fuentes que el CSS de la ruta declara —sacadas de los `assets` del manifest— y que cumplen el filtro. No hay valor por defecto, igual que en SvelteKit, Next y Astro: `@fontsource` trae un archivo por subset y precargarlos todos es bajar cirílico, griego y vietnamita en cada visita; el portal de escuela declara 16. En desarrollo no se precarga, porque depende del manifest del build.

  El filtro viaja en el bundle del servidor, que es lo único que comparten el adaptador y el SSG: la CLI llama a `runSsg()` sin opciones.

### Correcciones

- **Ningún recurso de `/assets/` se cacheaba.** El adaptador solo marcaba inmutables los `index|client|jsx-runtime-*.js`, nombres que ningún build actual produce. CSS, JS y fuentes salían sin `Cache-Control` ni validadores, y el navegador los volvía a pedir en cada carga. Con las fuentes, eso era un salto de tipografía en cada visita y no solo en la primera. Ahora todo lo que se sirve de `/assets/` va con `public, max-age=31536000, immutable`: Vite pone hash a todo lo de `assetsDir`, así que el criterio es la carpeta.

- **En desarrollo, los `<link>` de CSS no respetaban el orden de los `@import`.** El recorrido del grafo emitía primero la hoja que importa y después lo importado, al revés de la cascada. Con una hoja que importa un design system que a su vez importa Tailwind, `tailwindcss/index.css` salía de último y su escala por defecto pisaba la del design system hasta que hidrataba. Ahora el recorrido va en postorden: lo importado antes que quien lo importa.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.11.0           | 0.11.1        |
| `@calumet/suamox-cli`               | 0.3.0            | 0.4.0         |
| `@calumet/suamox-create-app`        | 0.5.0            | 0.5.1         |
| `@calumet/suamox-hono-adapter`      | 0.11.1           | 0.12.0        |
| `@calumet/suamox-vite-plugin-pages` | 0.15.0           | 0.16.0        |

## 0.23.0 (2026-09-20)

Los dos fallos de esta versión salieron de migrar una aplicación real a los paquetes publicados. Ninguno se ve desde dentro del monorepo, donde `workspace:` resuelve siempre a la versión de al lado.

### Breaking Changes

- **Los paquetes `@calumet/*` internos pasan de `dependencies` a `peerDependencies`.** Un paquete que se declara como dependencia normal se instala como **copia aparte** en cuanto los rangos divergen, y entonces corren dos runtimes a la vez.

  Pasó de verdad: `@calumet/suamox-cli@0.2.0` se publicó cuando `@calumet/suamox` estaba en 0.9.1, así que `workspace:^` quedó grabado como `^0.9.1`. En un `0.x` el caret no cruza la minor, de modo que al pasar el runtime a 0.10.0 la CLI se quedó atada a la 0.9.x y pnpm instalaba las dos. La CLI llama a `runSsg()` desde la suya, así que **`suamox build` corría el SSG viejo**, sin el arreglo del manifest de 0.21.0: una aplicación que prerenderizara generaba el HTML estático sin los `<link>` del CSS, avisando con una sola línea perdida entre la salida del build.

  Lo mismo valía para `router` → `suamox` y `suamox-head`, y para `ssr-runtime` → `suamox-head`. Ahí la copia doble ni siquiera avisa: dos `suamox-head` son dos contextos de React distintos, así que un `<Head>` de la aplicación se registra en un manager que nadie lee y el `<title>` desaparece en silencio. `hono-adapter` ya lo declaraba como peer y es el patrón que siguen ahora los demás.

  **Migración.** Con pnpm no hay que hacer nada: instala los peers solo. Con npm o yarn, una aplicación que solo tuviera `@calumet/suamox-router` instalado tiene que añadir `@calumet/suamox` y `@calumet/suamox-head` a su `package.json`. Ya no puede haber dos copias, así que un desajuste de versiones ahora avisa al instalar en vez de resolverse a código viejo.

### Correcciones

- **`create-app` generaba una aplicación que no arrancaba.** `src/pages/root.tsx` entró al template con el cambio de contrato de 0.20.0, pero los rangos de su `package.json` no se tocaban desde 0.18.0. El template quedó en el contrato nuevo —con `root.tsx`, sin `index.html` ni los dos entries— pidiendo `@calumet/suamox-vite-plugin-pages@^0.3.0` y `@calumet/suamox-cli@^0.1.0`, que son de antes del cambio. Una aplicación recién creada se quedaba sin ninguna entrada: ni la que tendría que poner el framework, ni la que el template ya no trae.

### Interno

- **`scripts/check-packages.mjs`**, que corre dentro de `pnpm test`. Comprueba las dos invariantes que fallaron: que ningún `@calumet/*` propio esté en `dependencies`, y que los rangos del template acepten las versiones del repo. Se verificó reintroduciendo los dos fallos: el guardia los marca.

  Es lo que separa estos dos del resto de fallos del repo. A los demás los cubre un test; a estos no los cubría nada, porque solo se ven instalando desde el registro y nada en CI instala desde el registro.

### Packages

| Paquete                        | Version anterior | Nueva version |
| ------------------------------ | ---------------- | ------------- |
| `@calumet/suamox`              | 0.10.0           | 0.11.0        |
| `@calumet/suamox-cli`          | 0.2.0            | 0.3.0         |
| `@calumet/suamox-create-app`   | 0.4.0            | 0.5.0         |
| `@calumet/suamox-hono-adapter` | 0.11.0           | 0.11.1        |
| `@calumet/suamox-router`       | 0.11.0           | 0.12.0        |

## 0.22.0 (2026-09-19)

### Features

- **`export const revalidate = true` en un layout: su loader corre en cada navegación.** 0.21.0 cerró el caso de la query, pero dejó fuera lo que el navegador no puede comparar: `locals`, una cabecera, la sesión. Un layout cuyo loader lea eso servía los datos de la primera página que se cargó de esa sección.

  ```tsx
  // src/pages/(admin)/layout.tsx
  export const revalidate = true;

  export function loader({ locals }: LoaderContext) {
    return { usuario: locals.usuario };
  }
  ```

  Lo declara el layout y no lo adivina el framework. Se evaluó detectarlo analizando el loader —el plugin ya parsea estos archivos con Oxc— y se descartó: casi todos destructuran `locals` o `request`, así que marcaría casi todos y la optimización no sobreviviría. React Router llegó al mismo reparto con `shouldRevalidate`: la decisión vive en la definición de la ruta.

  El resto de la cadena se sigue aprovechando; solo el layout que lo declara queda fuera de `stableLayouts`.

### Correcciones

- **Dos layouts distintos podían compartir el id `layout:root`.** El del raíz y el de una carpeta de ruta llamada `root` generaban la misma clave, y como `layoutData` se indexa por ahí, uno recibía los datos del loader del otro. En silencio. El id del raíz pasa a ser `layout:`, que ninguna carpeta puede producir.

- **Dos e2e clicaban antes de que la página hidratara.** El clic salía entonces como navegación nativa: uno se llevaba por delante el marcador que comprueba que no hubo recarga, y el otro veía el cache de layouts todavía vacío. En la suite pasaban porque el servidor de desarrollo ya tenía todo compilado; en solitario, no. Ahora esperan, como ya hacía el resto de tests de navegación.

### Interno

- `CONTRIBUTING.md` deja escrito que la palabra que cierra una issue va en inglés aunque el resto del texto esté en español. «Cierra #42» no la cierra; `Closes #42` sí.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-router`            | 0.10.0           | 0.11.0        |
| `@calumet/suamox-vite-plugin-pages` | 0.14.0           | 0.15.0        |

## 0.21.0 (2026-09-20)

### Seguridad

- **El manifest de Vite se servía público.** `GET /.vite/manifest.json` devolvía el manifest entero en producción: el mapa de cada fuente a su archivo construido, o sea los paths de todos los archivos de ruta bajo `src/pages/` —el inventario completo de páginas, incluidas las que no están enlazadas desde ningún sitio, como las de `(admin)` o `(privado)`— y las versiones exactas de las dependencias, que en pnpm vienen incrustadas en el path. Es el mismo bug que tuvo [Remix](https://github.com/remix-run/remix/issues/8589).

  Ahora el plugin lo mueve a `dist/.vite/manifest.json`, fuera del directorio que se sirve, y el adaptador y SSG lo buscan ahí con el sitio de Vite como respaldo, para un build hecho con un plugin anterior.

  SvelteKit lo resuelve de otra forma —construye a un directorio de staging y su adapter copia después sólo lo necesario—, pero eso pide un paso de copia que aquí no existe: `dist/client` **es** lo desplegado.

  **No se filtran los dotfiles.** Se probó y se descartó: `public/` significa «sirve esto», Vite lo copia entero al output, y bloquear lo que empieza por punto rompe `/.well-known/` —`security.txt`, los desafíos ACME de Let's Encrypt, `apple-app-site-association`—. Express llegó antes al mismo sitio: su default ignora dotfiles pero [no los de dentro de un directorio con punto](https://github.com/expressjs/serve-static/issues/54). Sacar el manifest del directorio servido ya cierra el agujero; filtrar encima costaba en cada petición y rompía un estándar.

### Correcciones

- **Un cambio de query ya no deja los layouts con datos viejos.** Un loader de layout recibe la `query` entera y nada declara cuál la lee, así que darlo por estable era adivinar. Es lo que hace [React Router](https://v2.remix.run/docs/route/should-revalidate/), que recarga todo ante un cambio de search params por no poder saberlo, y deja `shouldRevalidate` como opt-out explícito.

  La optimización se conserva donde importa: navegar entre hermanas sin cambio de query, ir atrás y adelante, o cambiar sólo un segmento del path siguen mandando `stableLayouts`. Lo que ya no pasa es servir el layout cacheado cuando la query cambió.

  Con esto se cierra parte del límite que documentaba 0.20.0. Lo que queda fuera son `locals` y el `url.pathname` leído por un layout que no cuelga de ese segmento; para eso sigue estando `revalidate()`.

### Interno

- `pnpm/action-setup` v4 → v6 en los dos workflows. La v4 apunta a Node 20 y GitHub la forzaba a 24 con un aviso en cada run.
- `CONVENTIONS_v1.md` pone al día las secciones de hidratación y estructura de salida, que dejaron de ser ciertas al salir del contrato los cuatro archivos. Las decisiones de diseño no se tocan.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.9.1            | 0.10.0        |
| `@calumet/suamox-hono-adapter`      | 0.10.0           | 0.11.0        |
| `@calumet/suamox-router`            | 0.9.0            | 0.10.0        |
| `@calumet/suamox-vite-plugin-pages` | 0.13.0           | 0.14.0        |

## 0.20.0 (2026-09-20)

### Breaking Changes

- **Los cuatro archivos que toda aplicación copiaba salen del contrato.** `index.html`, `src/entry-client.tsx`, `src/entry-server.tsx` y `src/vite-env.d.ts` eran idénticos en todos los proyectos y ninguno se podía cambiar: la CLI hardcodeaba la ruta del entry de servidor y la plantilla de desarrollo la del de cliente, así que la aplicación sólo estaba obligada a proveerlos con el contenido exacto. Los pone el framework.

  **Qué cambió.**

  - Las dos entradas las declara el plugin como módulos virtuales. La CLI de Vite no servía: resuelve `--ssr <entrada>` como ruta de archivo y un id virtual no lo es. Los nombres de los archivos emitidos no cambian: `dist/client/assets/entry-client-<hash>.js` y `dist/server/entry-server.js`.
  - Los tipos de `virtual:pages` los envía el paquete en `@calumet/suamox-vite-plugin-pages/client`.
  - El **CSS global se importa desde `src/pages/root.tsx`**, como cualquier otro CSS. En el root y no en `layout.tsx`: los dos envuelven la aplicación, pero sólo el root envuelve _siempre_, y una página con `export const layout = false` se sale de la cadena de layouts. El template trae un `root.tsx` por eso.
  - El adaptador y SSG encuentran la entrada del cliente por `isEntry`, que es lo que [Vite documenta](https://vite.dev/guide/backend-integration), en vez de por la clave `"index.html"`. Es compatible con un build viejo, porque una entrada HTML también lleva `isEntry`.

  **Impacto.** `@calumet/suamox-cli` y `@calumet/suamox-vite-plugin-pages` **tienen que subir juntos**: la CLI ya no manda la entrada de servidor, así que contra un plugin viejo no habría ninguna. `DevHandlerOptions.root` desaparece: existía sólo para buscar el CSS en `entry-client.tsx` y ya no lo lee nadie.

  **Migración.** Borrar los cuatro archivos, mover el import del CSS global de `entry-client.tsx` a `src/pages/root.tsx` —creándolo si no existe—, y cambiar `types` en el `tsconfig.json`:

  ```diff
  -    "types": ["vite/client"]
  +    "types": ["@calumet/suamox-vite-plugin-pages/client"]
  ```

  Si la aplicación necesita correr algo antes de que arranque el router, eso ahora vive en `src/client.ts`, que es **opcional**: el framework lo importa primero si existe.

- **`/__data` omite los layouts que no volvió a cargar, en vez de mandarlos como `null`.**

  **Qué cambió.** La respuesta de `/__data` llevaba `null` para los layouts que el cliente declaró estables. Ese `null` era indistinguible del de un loader que sí corrió y devolvió `null`, así que el cliente rellenaba los dos con lo que tenía cacheado. Un layout cuyo loader devuelve `null` legítimamente terminaba mostrando los datos de la ruta anterior — y la misma URL rendía distinto según se llegara por carga completa o por navegación SPA. Ahora el servidor sólo incluye los layouts que ejecutó, y lo que falta es lo que el cliente ya tiene.

  **Impacto.** `@calumet/suamox-hono-adapter` y `@calumet/suamox-router` **tienen que subir juntos**. Las dos mezclas rompen: un router viejo contra un adaptador nuevo deja sin datos a los layouts estables, y un router nuevo contra un adaptador viejo interpreta el `null` de un layout estable como dato real. No hay negociación de versión entre los dos, así que la incompatibilidad se manifiesta en tiempo de ejecución y sin aviso.

  **Migración.** Subir los dos paquetes en el mismo commit. No hay cambios en el código de la aplicación: ni los loaders, ni los layouts, ni la configuración del adaptador cambian de forma.

### Correcciones

- **En desarrollo faltaba el CSS de los layouts.** `/blog` enlazaba `blog.css` pero no `blog-layout.css`: el grafo de módulos se recorría sólo desde el archivo de la página, y un layout no cuelga de ahí —son hermanos que compone el runtime—. Producción sí lo incluía, porque resuelve por el manifest con `layoutFilePaths`, así que la diferencia sólo se veía en dev y el test que lo cubría era prod-only. Ahora se recorren los dos y hay un `dev-css.spec.ts` que lo fija.

- **El ejemplo publicaba la cabecera `Cookie` entera.** El loader de `[lang]/layout.tsx` devolvía `request.headers.get("cookie")` y lo pintaba en el DOM, así que el valor de cada cookie —`HttpOnly` incluida— viajaba en el HTML servido y en `window.__INITIAL_DATA__`. Lo que un loader devuelve llega al navegador, y ese es justo el patrón que no hay que copiar. Ahora sólo salen los nombres, que es lo que los e2e necesitaban para comprobar que la cabecera llegó al loader. Hay un test nuevo que afirma que el valor no aparece ni en el HTML ni en los datos iniciales.

### Interno

- `crearNonce` y `cabeceraCsp` pasan a `createNonce` y `cspHeader`. Eran los dos únicos identificadores en español que quedaban en `packages/*/src`; los comentarios y el CHANGELOG siguen en español.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.9.0            | 0.9.1         |
| `@calumet/suamox-cli`               | 0.1.4            | 0.2.0         |
| `@calumet/suamox-create-app`        | 0.3.3            | 0.4.0         |
| `@calumet/suamox-hono-adapter`      | 0.9.3            | 0.10.0        |
| `@calumet/suamox-router`            | 0.8.2            | 0.9.0         |
| `@calumet/suamox-vite-plugin-pages` | 0.12.2           | 0.13.0        |

## 0.19.0 (2026-09-20)

### Features

- **`<Head lang>`: el documento declara el idioma de la página, no el de la plantilla.** `<html lang>` estaba escrito en duro como `en`, así que una app que sirve español lo declaraba mal en todas sus rutas. Es el atributo del que un lector de pantalla saca la fonética con la que pronuncia la página entera.

  ```tsx
  export function loader({ url }: LoaderContext) {
    return { idioma: url.pathname.startsWith("/en") ? "en" : "es" };
  }

  export default function Layout({ children }: { children: ReactNode }) {
    const { idioma } = useLoaderData<typeof loader>();
    return (
      <>
        <Head lang={idioma} />
        {children}
      </>
    );
  }
  ```

  Va por el head manager y no por una opción del adaptador **porque es el único camino que comparten los tres modos de render**. Desarrollo, producción y SSG pasan todos por `renderPage`, así que el idioma viaja con la página renderizada. Una opción del servidor habría dejado fuera a SSG, que no tiene petición que consultar: `suamox ssg` a secas funciona sin configurar nada, porque una variante se prerenderiza con su propio pathname y el loader la ve entera.

  Al navegar dentro de la SPA el atributo se mueve solo: el documento no se vuelve a pedir, y sin eso un lector de pantalla seguiría leyendo la página nueva con la fonética de la anterior. Una página que no declara ninguno vuelve al que sirvió el servidor.

  Va declarado **una sola vez**, en el layout más externo que conoce el idioma. Si dos componentes lo declaran a la vez gana el último en registrarse, y ese orden no es el mismo en servidor que en cliente. Sin declarar nada, sigue saliendo `en`: ninguna app existente cambia.

  **Solo se acepta una etiqueta de idioma**, y cualquier otra cosa se descarta sirviendo `en` con un aviso. El valor puede venir de la URL —el ejemplo hace `lang: params.lang`— y no basta con escapar comillas: el documento generado **se reescribe con expresiones regulares antes de llegar al navegador**. El `transformIndexHtml` de desarrollo inyecta en la primera coincidencia de `<head`, y el pase del nonce busca `<script`. Dentro de un atributo entre comillas dobles un `<` es texto inerte para el parser, pero no para esos pases: un `lang` con `<head>` desviaba la inyección de Vite al interior del atributo, y las comillas que ella trae lo cerraban. Validar en vez de escapar cierra también el caso de un loader sin tipos que devuelva `null`, que si no reventaba la ruta con un 500. Cierra #42.

### Correcciones

- **Un layout bajo un segmento dinámico servía datos de la ruta anterior.** El router daba un layout por estable —y le decía al servidor que se saltara su loader— comparando solo su `routeId`, que es su directorio bajo `pages/`. Un layout en `[lang]/` tiene el mismo id para `/es/correos` y `/en/correos`, así que al saltar de un idioma a otro el layout seguía mostrando el anterior. Afectaba a cualquier layout cuyo loader lea `params`, no solo al idioma.

  Ahora se comparan también los parámetros que salen de la ruta del propio layout, que el `routeId` ya nombra. Un layout cuyos params no cambiaron sigue siendo estable, así que la optimización se mantiene: navegar entre dos páginas hermanas del mismo idioma no vuelve a pedir el loader del layout.

  **Límite conocido, y es más ancho de lo que suena:** lo que se compara son los params de la ruta del layout, no lo que su loader lee de verdad. Un loader de layout recibe la `url` y la `query` enteras, además de `locals`, así que **nada de eso dispara una revalidación**. El caso extremo es el layout raíz, que no cuelga de ningún segmento dinámico y por tanto es estable en todas las navegaciones: si su loader lee el query string, navegar de `?id=1` a `?id=2` le sirve los datos del primero. Para eso está `revalidate()`.

  De paso, el cache de layouts pasa a fijarse junto a los params y después del corte por navegación superada. Una navegación abandonada guardaba sus datos sin sus params, y la siguiente comparaba unos contra los otros.

- **Desarrollo y producción servían plantillas distintas.** El adaptador tenía su propia copia inline del documento, lo que hacía que el defecto del idioma hubiera que arreglarlo dos veces —y que un arreglo en una sola dejara el otro modo roto—. Ahora desarrollo arma el documento con `generateHTML`, la misma de producción y SSG, y después lo pasa por `transformIndexHtml`. De paso se alinea el orden del `<head>`: desarrollo ponía los estilos antes del contenido de `<Head>` y producción al revés.

### Packages

| Paquete                        | Version anterior | Nueva version |
| ------------------------------ | ---------------- | ------------- |
| `@calumet/suamox`              | 0.8.3            | 0.9.0         |
| `@calumet/suamox-head`         | 0.1.3            | 0.2.0         |
| `@calumet/suamox-hono-adapter` | 0.9.2            | 0.9.3         |
| `@calumet/suamox-router`       | 0.8.1            | 0.8.2         |

## 0.18.0 (2026-09-19)

Actualizacion del toolchain. Se cierran las dos entradas de **Sin actualizar (deliberado)** de 0.4.0: TypeScript 7 y el linter. Sin cambios en la API publica del framework.

### Dependencias

- **TypeScript 5.9.3 -> 7.0.2** (el port a Go). No hay 6.x estable, el salto es directo.
- **tsup 8.5 -> tsdown 0.23** en los siete paquetes.
- **ESLint + Prettier -> Oxlint + Oxfmt**, via `@calumet/elise-linter` 0.1.2 -> 0.9.0.
- **Vitest 4 -> 5**, **@types/node 24 -> 26**, **devalue 5 -> 6**, **magic-string 0.30 -> 1.4**, Vite 8.3, React 19.3, Hono 4.13, Playwright 1.63.

### TypeScript 7

Lo que 0.4.0 anoto como bloqueo sigue siendo cierto: TS 7 no lleva API programatica —no vuelve hasta 7.1— y `tsup --dts` muere en `rollup-plugin-dts` con `Cannot read properties of undefined (reading 'useCaseSensitiveFileNames')`. Lo que cambio es que ya hay salida: **tsdown**, de la gente de Rolldown, genera los `.d.ts` con `rolldown-plugin-dts`, que tiene un generador `tsgo` y habla con TypeScript 7 sin pasar por esa API. El otro bloqueo, `typescript-eslint`, desaparece al migrar el linter.

TS 7 tampoco incluye ya en automatico todo lo que hay en `node_modules/@types`: cada proyecto declara los suyos. `suamox-cli`, `suamox-create-app` y `@calumet/suamox` necesitan `"types": ["node"]` en su `tsconfig.json`; los demas resuelven los tipos de Node a traves de los de Vite.

`tsdown` emite `.mjs` cuando `platform` es `node`, que es su default, y los `exports` de los paquetes apuntan a `.js`. Va con `fixedExtension: false`: los paquetes ya son `type: module`, asi que `.js` de por si es ESM y el mapa de `exports` no se toca. El shebang de los dos CLI pasa del `banner` de tsup a la primera linea del fuente, que tsdown conserva y marca ejecutable.

### Linter

`@calumet/elise-linter` dejo de ser un preset de ESLint: 0.9.0 exporta `/oxlint` y `/oxfmt`, y el `/prettier` que consumia `prettier.config.js` ya no existe. `eslint.config.js` y `prettier.config.js` se van; entran `oxlint.config.ts` y `oxfmt.config.ts`.

En la primera pasada oxlint encontro cosas que el config viejo no miraba, porque ignoraba `tests/**` y no tenia `jsx-a11y` ni las reglas nuevas de React. Ver **Correcciones**.

**Se pierde el lint con tipos.** El config anterior usaba `tseslint.configs.recommendedTypeChecked` y oxlint todavia no lintea con el checker. `tsc` cubre buena parte, pero no `no-floating-promises` ni `no-misused-promises`.

### Supresiones de lint

Las 42 que habia se revisaron una por una, con `oxlint --report-unused-disable-directives` decidiendo cuales estaban muertas en vez de a ojo. Quedan 21, todas vivas:

- **Se borran 25** que no suprimian nada: las de `@typescript-eslint/require-await` en los tests de render, y las de `no-unsafe-*` en `hono-adapter`. Estas ultimas apuntaban a llamadas cuyo tipo ya esta declarado en el sitio —`assetHandler` con su `as`, `onRequest` con `MiddlewareFunction`—, o sea conservadurismo de typescript-eslint con los genericos de Hono, no agujeros. La unica que si marcaba un `any` de verdad es el `await import(serverEntryURL)` de `loadServerEntry`, y ahi la supresion se cambia por una linea que dice que nada comprueba la forma de ese modulo salvo el guardia de abajo.
- **Se acotan 8** de los e2e que estaban pelonas —`// eslint-disable-next-line` a secas apaga _todas_ las reglas de la linea siguiente— a `typescript/no-explicit-any`, que es lo unico que suprimian.
- Las demas se renombran de `eslint-disable-next-line @typescript-eslint/x` a `oxlint-disable-next-line typescript/x`.

`pnpm lint` corre con `--report-unused-disable-directives-severity=error`: **una supresion que deja de suprimir rompe el build**. Es lo que evita que vuelva a pasar. Va en el script y no en `oxlint.config.ts` porque el parser de oxlint 1.83 todavia no acepta el campo, aunque sus tipos ya lo declaren.

### Dependencias eliminadas

- **`@swc/wasm-typescript`** de `vite-plugin-pages`: estaba declarado y no lo importaba ningun archivo.
- **`acorn`** de sus tests, que era un segundo parser para revalidar la salida mientras la entrada ya se parseaba con `parseSync` —o sea, con Oxc—. Las dos puntas usan el mismo ahora.
- **`eslint`**, **`@eslint/js`**, **`typescript-eslint`** y **`prettier`** de la raiz, y **`@types/node`** de `suamox-router`, que no toca Node. El lockfile pierde unas 2000 lineas.

### Correcciones

- **`Head` violaba las reglas de hooks.** Con un manager en modo servidor salia por un `return` temprano antes de su `useEffect`, asi que el orden de los hooks dependia del modo. Nunca rompio porque el modo es fijo por arbol: era correcto por accidente. El efecto sube antes de cualquier salida y decide adentro.
- **El e2e `provides fresh data on back navigation` no comprobaba lo que decia.** Guardaba el timestamp del loader y no lo volvia a mirar: pasaba igual si la vuelta servia datos cacheados, que es justo lo que verifica. Ahora compara.
- Dos `<a href="#">` del ejemplo pasan a `/ingresar`.

### Sin actualizar (deliberado)

- **Vite+** (`vite-plus`) va por 0.3.3, en beta. Envuelve runtime, gestor de paquetes y toolchain detras de un solo `vp`: demasiado para un repo que publica librerias. Sus piezas —Oxlint, Oxfmt, Rolldown, tsdown— se adoptan sueltas, que es lo que hace esta version.
- **pnpm 10.14 -> 12.5**: cambia el formato del lockfile. Va en su propio PR, no mezclado con el toolchain.
- **ESLint 10** queda sin objeto: ya no hay ESLint.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.8.0            | 0.8.3         |
| `@calumet/suamox-cli`               | 0.1.3            | 0.1.4         |
| `@calumet/suamox-create-app`        | 0.3.1            | 0.3.3         |
| `@calumet/suamox-head`              | 0.1.1            | 0.1.3         |
| `@calumet/suamox-hono-adapter`      | 0.9.0            | 0.9.2         |
| `@calumet/suamox-router`            | 0.8.0            | 0.8.1         |
| `@calumet/suamox-vite-plugin-pages` | 0.12.0           | 0.12.2        |

## 0.17.0 (2026-09-08)

### Features

- **Middleware por directorio: un `middleware.ts` dentro de `src/pages/` protege esa carpeta y todo lo que cuelga de ella.** Exporta el mismo `onRequest` que el global.

  ```txt
  src/
    middleware.ts                 corre para todo
    pages/
      (privado)/
        middleware.ts             corre solo para lo de esta carpeta
        protegido.tsx             -> /protegido
  ```

  Es la forma preferida de autorizar, y sustituye al guardia por `pathname` en el global. **Los grupos de rutas quedan cubiertos**: `/protegido` no tiene nada en su URL que diga que esta en `(privado)`, y aun asi el guardia se aplica; con un guardia por `pathname` habria que mantener a mano la lista de rutas del grupo. Ese era el argumento de #34.

  La cadena va **por directorio y no por la de layouts** a proposito: una pagina con `layout = false` se salta los layouts, y un guardia no se puede desactivar cambiando la presentacion.

  Orden: primero el global, despues los de directorio de la raiz de `pages/` hacia la carpeta de la pagina. Todos comparten el mismo `locals`. El que no llama a `next()` corta. Funciona igual en `src/api/`.

  **El router pide `/__data` cuando la ruta tiene middleware, aunque no tenga loader.** Sin eso el guardia solo correria en la carga directa y no al navegar dentro de la SPA. React Router tiene ese mismo agujero y su solucion documentada es anadir un `loader` vacio a mano; aca no hace falta porque el plugin ya sabe en build que rutas tienen middleware. Hasta ahora la garantia dependia de que hubiera algun loader en la cadena de la pagina —en el ejemplo lo hay, el de `root.tsx`—, asi que era correcta por accidente.

  El guardia es codigo de servidor y no viaja al bundle del cliente: al navegador solo llega la bandera `hasMiddleware`. Si una pagina importa algo de un `middleware.ts`, el validador de fugas corta el build, porque ese archivo no pasa por el stripping —no es un archivo de ruta— y sus secretos acabarian en el navegador. Solo cuenta dentro de `src/pages/` y `src/api/`: `middleware` es un nombre corriente y un `src/lib/middleware.ts` o uno de `node_modules` es codigo de cliente normal.

  Un `middleware.ts` que no exporte `onRequest` **rompe el build**, en `src/pages/`, en `src/api/` y en el global de `src/middleware.ts` por igual. El modulo generado ata la cadena con `__mwN.onRequest`, asi que sin ese export quedaba `undefined`, el adaptador lo filtraba y la carpeta se quedaba sin guardia sin que nadie avisara. La garantia de verdad la da el adaptador: si una entrada de la cadena no es una funcion, lanza en vez de descartarla, porque un `export const onRequest = { handler }` pasa cualquier comprobacion por nombre. El chequeo del build es el aviso temprano, y no corta ante un `export *`, donde el nombre puede venir de otro modulo.

  Dos combinaciones que dejarian el guardia sin correr se cierran en vez de documentarse:

  - **`prerender = true` + middleware de directorio rompe el build.** El HTML prerenderizado se sirve desde disco sin middleware, asi que la pagina saldria entera; y solo en produccion, porque en desarrollo no hay `dist/static` y el guardia si corre. El corte mira las cadenas de directorio: un guardia que solo viva en el global no lo dispara, porque tampoco corre en toda navegacion (ver #41).
  - **`csr = true` + middleware.** La condicion de csr en el router se salta el viaje al servidor, y con el el guardia. Ahora una ruta con middleware lo hace igual, y el endpoint `/__data` no corre los loaders de una ruta csr: ese viaje existe solo para el guardia, y correrlos habria hecho que la pagina renderizara distinto segun se llegue por navegacion o por URL directa.

  Ademas, dos rutas duplicadas **rompen el build** en vez de avisar: cual gana depende del orden, y si una esta en una carpeta protegida y la otra no, eso decide si el guardia corre. En desarrollo se sigue avisando sin cortar.

  Ver [middleware](./docs/guias/middleware.md#middleware-por-directorio). Cierra #34.

## 0.16.0 (2026-09-08)

### Deprecaciones

- **`vite-plugin-pages`: el segmento opcional `[[lang]]` queda deprecado.** Sigue funcionando y ahora avisa al arrancar y en cada build. Se quita en una version proxima.

  Existia para tener un idioma por defecto sin prefijo, y **no sirve para eso en cuanto la app tiene paginas con parametro**: `[[lang]]/[slug].tsx` genera `/:lang` y `/:slug`, que casan las mismas URLs, y nada en el patron permite saber si `/mision-y-vision` es el idioma o el slug. Con [reroute](./docs/guias/reroute.md) el idioma no entra a la tabla de rutas y la ambiguedad no llega a existir, con la mitad de entradas generadas.

  Migracion: saca la pagina de la carpeta opcional y lee el prefijo de `url`, que llega intacta al loader.

  ```diff
  - // src/pages/[[lang]]/ingresar.tsx
  - export function loader({ params }: LoaderContext) {
  -   return { idioma: params.lang ?? "es" };
  - }
  + // src/pages/ingresar.tsx
  + export function loader({ url }: LoaderContext) {
  +   return { idioma: idiomaDe(url) };
  + }
  ```

  El ejemplo ya esta migrado. Cierra #29.

### Correcciones

- **`vite-plugin-pages`: que ruta ganaba dependia de como se llamara el parametro.** `calculatePriority` no miraba `isIndex`, asi que `/:lang` —de `[lang]/index.tsx`— y `/:slug` puntuaban 105 los dos y desempataba el orden alfabetico del path generado. Renombrar `[slug].tsx` a `[articulo].tsx` invertia el resultado: `/en` pasaba de servir la home a servir la pagina del articulo. Mismo codigo, mismo arbol, comportamiento distinto por el nombre de un archivo.

  Un index suma ahora 2 de prioridad, como el `indexRouteValue` de React Router, y le gana a su hermano dinamico por regla. Vale menos que un segmento estatico (10) para que `/ingresar` siga ganandole a `/:lang`.

  Lo que sigue empatado son dos patrones con la **misma forma** —`/blog/:slug` y `/blog/:id`—, que casan exactamente las mismas URLs: ahi cual gane es arbitrario se ordene como se ordene, y el desempate alfabetico se queda para que al menos sea estable entre builds.

  Cierra #28.

## 0.15.0 (2026-09-08)

### Breaking Changes

- **`ssr-runtime`: `isSafeRedirectUrl` pasa a llamarse `hasSafeRedirectProtocol`.** El nombre prometia validar el destino y solo miraba el esquema: `isSafeRedirectUrl("https://evil.com")` devolvia `true`. No era un fallo de la funcion —hace exactamente lo que pedia la CVE de la que salio, [GHSA-2w69-qvjg-hvjx](https://github.com/remix-run/react-router/security/advisories/GHSA-2w69-qvjg-hvjx), que es XSS por protocolo, no open redirect— sino del nombre.

  Migracion: renombra los usos. Si el destino viene del usuario, cambia ademas a `isSameOriginRedirect` (ver abajo).

  ```diff
  - import { isSafeRedirectUrl } from "@calumet/suamox";
  + import { hasSafeRedirectProtocol } from "@calumet/suamox";
  ```

### Features

- **`ssr-runtime`: `isSameOriginRedirect()` para destinos que vengan del usuario.** Comprueba que la URL resuelva dentro del propio origen, que es lo que cierra un open redirect. Cubre las formas que no lo parecen: `//evil.com` y `/\evil.com` resuelven las dos al origen `evil.com`, porque el parser de URL trata `\` como `/`.

  ```ts
  const returnTo = ctx.query.get("returnTo");
  redirect(returnTo && isSameOriginRedirect(returnTo, ctx.url.origin) ? returnTo : "/");
  ```

  El reparto queda: `hasSafeRedirectProtocol` para lo que escribe la app —un `redirect("https://checkout.stripe.com/...")` es legitimo, y es lo que aplica el router a los redirects que llegan por `/__data`—, `isSameOriginRedirect` para lo que llega de fuera. La guia de data loading tenia el ejemplo al reves: recomendaba la validacion por protocolo justo para un `?returnTo=`.

  Cierra #35.

### Correcciones

- **`ssr-runtime`: `matchRoute` re-partia el patron y el pathname por cada ruta candidata.** Con 24 rutas, una URL que no casa hacia hasta 48 `split` y 48 arrays por llamada, y `matchRoute` corre en cada peticion del servidor, en cada navegacion del cliente y en cada hover sobre un enlace.

  El patron de una ruta se compila una vez y se guarda en un `WeakMap` por objeto de ruta; el pathname se parte una sola vez por llamada, no una por candidata.

  | caso                             | antes     | despues  |          |
  | -------------------------------- | --------- | -------- | -------- |
  | estatica pronto en la tabla      | 235 ns    | 228 ns   | -3%      |
  | dinamica al final                | 531 ns    | 391 ns   | -26%     |
  | sin match, recorre toda la tabla | 740 ns    | 379 ns   | **-49%** |
  | pathname de 200 segmentos        | 28.056 ns | 6.106 ns | **-78%** |

  Cierra #32.

## 0.14.1 (2026-09-08)

### Correcciones

- **`hono-adapter`: en SSR de produccion ninguna pagina emitia su CSS ni sus preload.** `toManifestKey` generaba `src/pages/blog/dinamico.tsx`, pero el build del cliente importa paginas y layouts con el query de stripping, asi que el manifest las indexa como `src/pages/blog/dinamico.tsx?__suamox-client-route`. El lookup no resolvia nunca y cada pagina salia con la hoja global y nada mas: FOUC y un round trip extra.

  No se veia porque los unicos tests de CSS por ruta cubren `/blog` y `/blog/hello-world`, que son SSG y resuelven el manifest por otro camino, el de `ssg.ts`, que si tenia la clave bien. Se agrega `/blog/dinamico` al ejemplo —misma carpeta y mismo layout, pero sin `prerender`— y su e2e.

  De paso, `collectManifestAssets` recibe ahora la ruta ya casada en vez de casarla por su cuenta: usaba el `matchRoute` del adaptador, que no es el del bundle del servidor, asi que con un `src/reroute.ts` declarado resolvian distinto y habria calculado los assets de otra pagina. Tambien ahorra un match por peticion.

  Cierra #33.

- **`hono-adapter`: el hook `onRequest` del adaptador no corria para las paginas SSG.** El HTML prerenderizado se servia antes que el hook, asi que el logging y los headers de infraestructura se saltaban toda ruta con `prerender = true`. Ahora se sirve entre `onRequest` y el middleware de la app.

  El middleware de `src/middleware.ts` sigue sin correr para esas paginas, y es deliberado: su HTML se genero en el build y es el mismo para todo el mundo, asi que no hay nada que un guardia por peticion pueda decidir. Es lo que hacen React Router, SvelteKit y Astro. Queda escrito en `docs/guias/middleware.md` y `docs/guias/ssg.md`: **una pagina prerenderizada no se puede proteger con middleware**.

  Cierra #31.

## 0.14.0 (2026-09-08)

### Breaking Changes

- **`ssr-runtime`: `renderPage` se mueve a `@calumet/suamox/server`.** Era la unica pieza del entry principal que importaba `react-dom/server`, y ese import estatico arrastraba la libreria entera al bundle del navegador.

  Migracion: cambia el import. Solo afecta a codigo de servidor —adaptadores y entries SSR—; nada del navegador lo usaba.

  ```diff
  - import { renderPage } from "@calumet/suamox";
  + import { renderPage } from "@calumet/suamox/server";
  ```

  Si declaras los tipos de `virtual:pages/server` a mano, actualiza tambien esa linea:

  ```diff
  - export const renderPage: typeof import("@calumet/suamox").renderPage;
  + export const renderPage: typeof import("@calumet/suamox/server").renderPage;
  ```

### Correcciones

- **`react-dom/server` viajaba entero al navegador: 197 KB que nunca se ejecutaban.** `react-dom` no declara `sideEffects: false`, asi que Rollup no podia sacudirlo, y cualquier chunk que tocara `@calumet/suamox` —el router lo toca siempre— lo arrastraba. Ademas iba con `<link rel="modulepreload">` en el HTML, o sea que se descargaba y parseaba en cada visita.

  Medido sobre `examples/basic`: el JS del cliente pasa de **453.667 a 256.429 bytes**, un 43% menos. El chunk de 197.238 bytes con `renderToStaticMarkup`, `renderToString` y `renderToReadableStream` desaparece, y ya no aparece en la lista de precarga.

  Cierra #30.

## 0.13.0 (2026-09-08)

### Breaking Changes

- **`router`: `revalidar()` pasa a llamarse `revalidate()`.** El API publico esta en ingles (`loader`, `getStaticPaths`, `prerender`, `onRequest`) y esta era la unica excepcion. Afecta a la funcion del paquete y al metodo de `RouterInstance`.

  Migracion: renombra los usos.

  ```diff
  - import { revalidar } from "@calumet/suamox-router";
  - await revalidar();
  + import { revalidate } from "@calumet/suamox-router";
  + await revalidate();

  - await router.revalidar();
  + await router.revalidate();
  ```

### Features

- **`reroute`: traducir la URL a una ruta antes de casar.** Un `src/reroute.ts` que exporte `reroute(pathname)` decide contra que ruta se casa cada URL, sin tocar la barra de direcciones. El caso que lo motiva es el prefijo de idioma: `src/pages/` deja de saber que existen los idiomas, y `/en/mision-y-vision` y `/mision-y-vision` casan los dos `[slug].tsx`.

  ```ts
  // src/reroute.ts
  const IDIOMAS = ["en"];

  export function reroute(pathname: string): string | void {
    const [, primero, ...resto] = pathname.split("/");
    if (IDIOMAS.includes(primero)) {
      return "/" + resto.join("/");
    }
  }
  ```

  El hook se registra en el modulo generado de **cliente y servidor**, al reves que el middleware, que es solo del servidor: si un lado casara una ruta distinta del otro, la hidratacion no coincidiria. Por eso vive en su propio archivo y no en `src/middleware.ts`.

  `context.pathname` del middleware pasa a ser **la ruta que caso**, con el reroute ya aplicado, en SSR, en `/__data` y en las rutas de API. Si siguiera siendo la URL pedida, un guardia por ruta se evaluaria sobre una direccion y se renderizaria otra: con un alias `/mx/*` y un `pathname.startsWith("/protegido")`, `/mx/protegido` servia la pagina protegida. Lo calcula `resolveRoutePathname()`, que el adaptador llama directamente en vez de leerlo del resultado del match: `entry.matchRoute` es un punto de extension del entry-server y no puede ser de donde sale un valor con relevancia de seguridad. La URL original sigue intacta en `context.url`.

  Ese pathname va **decodificado**, asi que se normaliza antes de entregarlo: el parser de URL trata `\` como `/` en esquemas especiales, y sin colapsar las barras iniciales `/%5Cevil.com` llegaba al middleware como `/\evil.com`, que resuelve al origen `evil.com`. Un `redirect(context.pathname)` habria sido un open redirect, y `isSafeRedirectUrl()` lo da por bueno porque solo mira el protocolo. Pasaba con o sin reroute, en cuanto la app tuviera un catch-all.

  Un alias de prefijo **no** alcanza `/api/`, porque el servidor monta esas peticiones por el path crudo; el path de la API sí se reroutea una vez dentro.

  Esto es lo que el segmento opcional `[[lang]]` no puede hacer. `[[lang]]/[slug].tsx` genera `/:lang` y `/:slug`, que casan las mismas URLs, y nada en el patron permite saber si `/mision-y-vision` es el idioma o el slug: es ambiguo, no dificil. Remix documenta la misma ambiguedad y la resuelve casando avidamente mas un redirect en el loader; con reroute el idioma no entra a la tabla de rutas y la ambiguedad no llega a existir.

  Ver [reroute](./docs/guias/reroute.md).

- **`ssr-runtime`: `variants` para prerenderizar las URLs del reroute.** La tabla de rutas no conoce las URLs que solo existen por el reroute, asi que el SSG no las encontraba. `src/reroute.ts` puede exportar el sentido inverso y el prerenderizado escribe esas variantes por cada pathname que ya iba a generar, `getStaticPaths` incluido.

  ```ts
  export function variants(pathname: string): string[] {
    return IDIOMAS.map((idioma) => (pathname === "/" ? `/${idioma}` : `/${idioma}${pathname}`));
  }
  ```

  Si una variante no vuelve a su ruta canonica —`variants` y `reroute` tienen que ser inversas— el SSG la salta y avisa, en vez de escribir un 404 en silencio.

## 0.12.0 (2026-09-06)

### Features

- **`ssr-runtime`: `useClientValue()`, estado del navegador sin el salto de la hidratacion.** Cuando una pantalla depende de `sessionStorage` o de una cookie de JS, el HTML del servidor sale con un valor por defecto y React lo corrige al hidratar: el usuario ve el estado equivocado un instante. El hook devuelve el fallback en SSR y registra un `<script>` inline que corrige el DOM en cuanto el parser lo alcanza; el valor con el que React trabaja sale de ejecutar `resolve` en el cliente.

  ```tsx
  const isLoggedIn = useClientValue(false, () => !!sessionStorage.getItem("idUsr"), {
    show: "#btn-logout",
    hide: "#btn-login",
  });

  <button id="btn-logout" hidden={!isLoggedIn}>Salir</button>
  <a id="btn-login" hidden={isLoggedIn}>Ingresar</a>
  ```

  `show` y `hide` aplican el atributo `hidden` nativo en vez de un `data-*` con CSS del framework. En el JSX se escribe `hidden={!isLoggedIn}` a secas: React omite el atributo cuando vale `false`, mientras que un `data-*` lo emitiria como la cadena `"false"` y un selector `[data-x]` acabaria casandolo igual. Ademas `hidden` es semantico y no obliga a inyectar CSS global. Los elementos parcheados llevan `suppressHydrationWarning`, que no es obligatorio y solo calla el aviso de consola en desarrollo: React compara su render de hidratacion, construido desde `getServerSnapshot`, contra el DOM que el script ya corrigio.

  **El valor de React no viaja en el script.** El cliente ejecuta `resolve` por su cuenta, con `useSyncExternalStore`, y el script inline solo adelanta la correccion del DOM al primer pintado. Emparejar cliente y servidor por una clave derivada del codigo no funciona: el minificador reescribe el cuerpo de la funcion, asi que el bundle de servidor y el de cliente no producen la misma. Con este reparto un fallo del script cuesta el parpadeo, no el valor.

  El codigo inyectado se escapa antes de emitirlo (`</script` y `<!--`), sobre la cadena ya montada con los selectores dentro, que es la via por la que entrarian datos. Los selectores se serializan, nunca se concatenan. No se escapa `<` entero como en los datos del loader: aqui el contenido es codigo y romperia cualquier comparacion `a < b`. El script va en un `try/catch` para que un fallo suyo no tumbe la pagina.

  El registro de scripts es por peticion, como el de `head`: compartirlo entre peticiones pondria los scripts de un usuario en el HTML de otro.

  Ver [prehydrate](./docs/guias/prehydrate.md).

- **CSP para los scripts inline, en SSR y en SSG.** Un script inline no se ejecuta con una CSP estricta, y hasta ahora no habia forma de autorizarlo. En SSR el adaptador genera un nonce por peticion, lo aplica a los scripts y emite la cabecera; en SSG no hay peticion, asi que se emite el hash de cada script en un `<meta http-equiv>` de la propia pagina, como hace Astro.

  ```ts
  await createServer({ port: 3000, csp: true });
  await runSsg({ csp: true });
  ```

  El hasher vive en `@calumet/suamox/csp` para que `index.ts`, que tambien se carga en el navegador, no tenga que importar `node:crypto`.

### Correcciones

- **`hono-adapter`: los scripts inline del servidor de desarrollo se inyectaban con `String.replace` y una cadena de reemplazo.** En esa posicion `$&` y `` $` `` son patrones de sustitucion, asi que un `resolve` que los contuviera reinyectaba el HTML anterior —con su `</script>` dentro— y cerraba el bloque antes de tiempo. El escape del payload no lo veia, porque ese `</script>` lo metia el propio `replace` despues de escapar. Ahora el reemplazo va en funcion, que desactiva los patrones. Afectaba tambien a la inyeccion de `window.__INITIAL_DATA__`, que ya estaba antes.

### Packages

| Paquete                        | Version anterior | Nueva version |
| ------------------------------ | ---------------- | ------------- |
| `@calumet/suamox`              | 0.3.1            | 0.4.0         |
| `@calumet/suamox-router`       | 0.5.0            | 0.6.0         |
| `@calumet/suamox-hono-adapter` | 0.5.0            | 0.6.0         |

## 0.11.0 (2026-09-05)

### Features

- **`vite-plugin-pages`: el build del cliente falla si codigo de servidor llego al bundle.** El stripping de exports y el bloqueo de `.server.ts` actuan mientras se resuelve el import; los dos son la primera linea, y hasta ahora nadie comprobaba el resultado. Al cerrar el build del cliente el plugin recorre los modulos que quedaron en cada chunk y aborta si encuentra un `*.server.*`, una ruta de `src/api/` o un builtin de Node.

  ```txt
  [suamox:pages] Server-only code reached the client bundle:

    assets/informe-Dcku00bO.js
      - __vite-browser-external (Node builtin, unavailable in the browser)
  ```

  Mira los modulos que el bundler incluyo, no el texto del bundle, asi que no depende de que un nombre sobreviva al minificador ni se le escapa por un identificador renombrado. Cubre lo que evade a los otros dos mecanismos: un alias, otro plugin que resuelve antes, un import dinamico. El caso que atrapa en la practica es mas simple: usar `node:fs` en el componente en vez de en el loader, que ningun mecanismo anterior veia porque el import es legitimo hasta que se decide para que bundle va.

  El nombre del chunk apunta a la pagina culpable. Vite no deja `node:fs` tal cual en el bundle del navegador —lo sustituye por un stub vacio, `__vite-browser-external`— asi que ese stub es la huella que se busca, no el nombre del modulo.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-vite-plugin-pages` | 0.7.0            | 0.8.0         |

## 0.10.0 (2026-09-05)

### Features

- **`vite-plugin-pages`: `src/pages/root.tsx`, el nivel de app que no se salta nadie.** `export const layout = false` sacaba a la pagina de toda la cadena, y ahi se iba tambien `src/pages/layout.tsx`. Ese no era un layout mas: al no haber ningun envoltorio por encima de las rutas, era el unico sitio donde una app podia montar lo que necesita cada pantalla. Una app con el proveedor de i18n ahi veia las pantallas con la bandera salir con las claves en crudo, y la redireccion de idioma que vivia en su loader dejaba de correr. Ninguna de las dos falla al compilar ni al servir: responden 200 y el defecto solo se ve leyendo el HTML.

  ```tsx
  // src/pages/root.tsx
  export function loader({ url }: LoaderContext) {
    return { idioma: idiomaDeLaUrl(url) };
  }

  export default function Root({ children }: { children: ReactNode }) {
    const { idioma } = useRouteLoaderData<typeof loader>("root")!;
    return <I18nProvider idioma={idioma}>{children}</I18nProvider>;
  }
  ```

  Envuelve todas las rutas, va por encima de la cadena de layouts y `layout = false` ya no se lo salta: lo que la bandera quita es el cromo de la carpeta, no la app. Es un layout a todos los efectos —acepta `loader`, sus datos se leen con `useRouteLoaderData("root")`, un `redirect()` desde ahi aplica a toda la app, y su CSS entra en el HTML prerenderizado— solo que siempre primero en la cadena. Su route ID es `"root"`, no `layout:root`, que sigue siendo el de `src/pages/layout.tsx`.

  Es el reparto de Nuxt, de donde viene `layout: false`: `app.vue` por encima y los layouts debajo, asi que la bandera nunca tira los proveedores. Remix y React Router llegan a lo mismo por otra via —`padre_.hijo` te saca del layout intermedio pero te sigue anidando en `root.tsx`— y Next directamente hace obligatorio el layout raiz. Los tres coinciden en que hay un nivel que no se salta.

  Es opcional: una app sin `root.tsx` no cambia en nada. Solo cuenta en la raiz de `pages/`; uno anidado en una subcarpeta sigue siendo una pagina normal.

### Breaking Changes

- **`src/pages/root.tsx` deja de ser una ruta.** Una app que tuviera ese archivo como pagina servia `/root`; ahora pasa a ser el envoltorio de la app. Renombrar el archivo si se quiere conservar la ruta. Solo aplica al que este en la raiz de `pages/`.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-vite-plugin-pages` | 0.6.1            | 0.7.0         |

## 0.9.1 (2026-09-05)

### Correcciones

- **`ssr-runtime`: el HTML prerenderizado perdia el CSS de la pagina y de sus layouts.** El SSG buscaba en el manifest de Vite con la ruta del modulo relativa a la raiz (`src/pages/blog/index.tsx`), pero el build del cliente importa paginas y layouts con el query de stripping que agrega `@calumet/suamox-vite-plugin-pages`, asi que el manifest las indexa como `src/pages/blog/index.tsx?__suamox-client-route`. Ninguna clave coincidia, la unica entrada que aportaba estilos era la de `index.html`, y un `import "./blog.css"` dentro de una pagina o de un layout no dejaba `<link>` en el HTML estatico. Como el HTML prerenderizado no trae scripts, esos estilos no llegaban nunca: la pantalla salia sin ellos. Ahora la clave se arma con el query, con lo que el CSS de la ruta y el de cada layout entran en el HTML.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.3.0            | 0.3.1         |
| `@calumet/suamox-vite-plugin-pages` | 0.6.0            | 0.6.1         |

## 0.9.0 (2026-09-05)

### Features

- **`ssr-runtime`: `useLoaderData()`, `useRouteLoaderData()` y `PageProps` toman el tipo del loader.** El generico tomaba el tipo de los datos, asi que cada pagina derivaba la conversion a mano (`type Datos = Awaited<ReturnType<typeof loader>>`) o repetia la forma, que es peor: el tipo escrito a mano compila igual cuando el loader pasa a devolver otra cosa, y nadie se entera hasta que la pagina lee `undefined`. Ahora se pasa la funcion, como en Remix y React Router:

  ```tsx
  export async function loader({ params }: LoaderContext) {
    return { producto: await fetchProducto(params.id) };
  }

  export default function ProductoPage({ data }: PageProps<typeof loader>) {
    const { producto } = useLoaderData<typeof loader>();
  }
  ```

  No rompe nada y no hace falta ni una mayor ni un nombre nuevo conviviendo. `LoaderData<L>` solo infiere cuando `L` es una funcion y devuelve el tipo tal cual cuando no lo es, asi que las llamadas que pasan el tipo de los datos (`useLoaderData<{ categories: string[] }>()`) siguen dando exactamente lo mismo. Es la forma del `SerializeFrom` de React Router. Para leer el loader de otro nivel, `import type { loader as layoutLoader } from "../layout"` no deja rastro en el bundle.

- **Los datos del loader viajan con devalue: un `Date` llega siendo un `Date`.** El transporte era `JSON.stringify`, asi que el tipo inferido tenia que mentir o degradarse: una fecha salia `Date` del loader y llegaba `string` al componente, y el mismo componente se comportaba distinto en el servidor y al hidratar. Ahora `window.__INITIAL_DATA__` y `/__data` usan [devalue](https://github.com/Rich-Harris/devalue), asi que lo que devuelve el loader es lo que llega:

  ```tsx
  export async function loader() {
    return { publicado: new Date(), vistas: new Set([1, 2]) };
  }

  export default function Nota() {
    const { publicado } = useLoaderData<typeof loader>();
    return <time>{publicado.toLocaleDateString("es")}</time>;
  }
  ```

  Sobreviven `Date`, `Map`, `Set`, `RegExp`, `URL`, `BigInt`, typed arrays, `undefined`, `NaN`, `-0`, los arrays con huecos y las referencias ciclicas o compartidas: dos campos que apuntaban al mismo objeto lo siguen haciendo despues de hidratar. Con eso `LoaderData<L>` es `Awaited<ReturnType<L>>` a secas y no hace falta ningun tipo de conversion.

  Es lo que hacen SvelteKit y Nuxt, que usan devalue tambien; React Router llego a lo mismo por otra via (turbo-stream) al dejar atras su `SerializeFrom`. devalue pesa unos 2 kB en el cliente, no tiene dependencias, y su `parse` no usa `eval`, asi que no pide aflojar la CSP.

  De regalo, devalue rechaza las claves `__proto__`. Antes `window.__INITIAL_DATA__` se emitia como literal de objeto, donde `__proto__:` fija el prototipo: un loader que devolviera JSON externo sin filtrar dejaba al atacante controlar propiedades heredadas del `data` que llega al componente.

### Breaking Changes

- **El formato de `window.__INITIAL_DATA__` y de `/__data` ya no es JSON plano.** Es el formato aplanado de devalue, que se lee con `deserializeData()`:

  ```js
  window.__INITIAL_DATA__ = [{ time: 1, secret: 2 }, "2026-09-05T05:27:01.359Z", "server-only"];
  ```

  Afecta a quien lea `window.__INITIAL_DATA__` a mano o llame a `/__data` desde fuera del router; un test que hiciera `expect(await response.json()).toEqual({ ... })` ahora tiene que envolverlo en `deserializeData()`. `serializeData()` sigue exportado y cambia de formato en consecuencia, y se le suma `deserializeData()`.

  Los tres paquetes comparten el formato, asi que **`@calumet/suamox`, `@calumet/suamox-router` y `@calumet/suamox-hono-adapter` tienen que actualizarse juntos.**

- **Las instancias de clase en el retorno de un loader pasan a dar error.** `JSON.stringify` las convertia en silencio llamando a su `toJSON()`, con lo que un `Decimal` de Prisma llegaba al componente como `string` aunque el tipo dijera `Decimal`. devalue no sabe reconstruir esa clase en el navegador y prefiere fallar a mandar otra cosa:

  ```txt
  DevalueError: Cannot stringify arbitrary non-POJOs
    at .producto.precio
  ```

  **Migracion.** Convertir en el loader, que es lo que Next.js lleva anos recomendando para su frontera equivalente: `return { ...producto, precio: producto.precio.toString() }`. Las funciones y los simbolos tampoco viajan, por lo mismo.

  Los datos binarios (`Buffer`, `TypedArray`, `ArrayBuffer`) tambien se rechazan, y no por gusto: devalue serializa el `ArrayBuffer` de respaldo entero, no solo la vista, y en Node el pool de `Buffer` se comparte entre peticiones. Un `Buffer.from("v1")` de dos bytes servia 64 KB de memoria del proceso al visitante, con trozos de otras peticiones dentro. Lo encontro una revision de seguridad de esta misma rama; el PoC servia 87.440 bytes por un valor de 2 bytes. Convierte a base64 en el loader o sirve el binario desde su propia ruta.

  SvelteKit y Nuxt resuelven este caso con un hook para registrar tipos propios (`transport`, `definePayloadReducer`). Aqui no existe todavia; SvelteKit tardo dos anos en dar con la forma de esa API y merece su propio diseno.

  `useStaticProps()` no cambia: sus props son server-only, no se serializan y siguen llegando vivas.

### Correcciones

- **`vite-plugin-pages`: el stripping ya no deja en el cliente los imports que solo usa el loader.** El proxy del cliente sustituia la pagina por `export { default } from "<la pagina>"`, asi que Rollup volvia a entrar al archivo original y evaluaba sus imports de arriba: los que solo usaba el loader se caian unicamente si el modulo importado era libre de efectos. Uno con codigo de nivel de modulo —registrar una clave de cache, leer el entorno— viajaba entero al bundle del cliente, justo lo contrario de lo que promete la entrada de 0.2.6.

  Medido en una app real, con un layout y cuatro paginas que leen del backend en sus loaders: 846.885 B de JS de cliente con el cuerpo del loader escrito en la propia pagina, contra 821.162 B sacandolo a un modulo aparte traido con `await import()`. Esos 22 KB de diferencia eran dos modulos de servidor que el navegador descargaba sin usar, y el `import()` si desaparecia porque se iba con el loader. El efecto practico era que la app tenia que hacer justo lo que el stripping venia a ahorrar.

  Ahora el modulo se reescribe en su sitio, como en el plugin de Vite de React Router: se borran las declaraciones de los exports de servidor y despues se podan los imports y las declaraciones de nivel superior que quedaron sin usar, asi que el import se va aunque el modulo importado tenga efectos. Se conservan los imports sin bindings (`import "./estilos.css"`), las declaraciones cuyo inicializador tiene efectos y cualquier helper que el componente siga usando.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.2.12           | 0.3.0         |
| `@calumet/suamox-router`            | 0.4.1            | 0.5.0         |
| `@calumet/suamox-hono-adapter`      | 0.4.2            | 0.5.0         |
| `@calumet/suamox-vite-plugin-pages` | 0.5.0            | 0.6.0         |

## 0.8.0 (2026-09-01)

### Features

- **`vite-plugin-pages`: `export const layout = false` saca a una pagina de su cadena de layouts.** Los layouts se recogen subiendo por la cadena de carpetas hasta `pages/`, y un grupo no corta ese ascenso, asi que una pantalla no podia salirse del layout de su carpeta: la unica salida era sacarla de la carpeta y duplicar el segmento padre.

  ```tsx
  // src/pages/[[lang]]/ingresar.tsx
  export const layout = false;
  ```

  Es por pagina, asi que sus hermanas de la misma carpeta conservan el layout. Los loaders de los layouts que se salta tampoco se ejecutan: la decision se toma al escanear, no al renderizar, asi que el modulo de rutas no los declara y ni el endpoint `/__data` ni el SSR los llaman.

  El valor tiene que ser el literal `false`. A diferencia de `prerender` y `csr`, que se leen en tiempo de ejecucion, la cadena de layouts se resuelve al generar el modulo de rutas, asi que el valor se lee del AST de Oxc en el mismo parseo que ya detectaba los exports. Un `layout = false` dentro de un comentario o de un string no cuenta, y `layout = true` no desactiva nada.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-vite-plugin-pages` | 0.4.0            | 0.5.0         |

## 0.7.0 (2026-09-01)

### Features

- **`vite-plugin-pages`: segmento opcional `[[param]]`.** Un archivo compila a dos rutas, una sin el parametro y otra con el, asi que un idioma por defecto sin prefijo deja de necesitar un espejo por pantalla:

  ```txt
  src/pages/[[lang]]/ingresar.tsx  ->  /ingresar  y  /:lang/ingresar
  src/pages/[[lang]]/index.tsx     ->  /          y  /:lang
  ```

  Las dos rutas comparten archivo, layouts y loader. En la ruta sin prefijo el parametro llega indefinido, no como cadena vacia, asi que `params.lang ?? "es"` es la forma natural de leerlo. La sintaxis es la de SvelteKit: los parentesis ya estan tomados por los grupos de rutas.

  Antes `[[lang]]` no daba error, caia por la rama de `[param]` y producia un parametro llamado literalmente `[lang]`: `[[lang]]/ingresar.tsx` compilaba a `/:[lang]/ingresar`.

  Dos restricciones, las dos con error de compilacion:

  - Un solo opcional por ruta.
  - Lo que sigue al opcional tiene que ser estatico. `[[lang]]/[producto].tsx` generaria `/:producto` y `/:lang/:producto`, que casan las mismas URLs sin forma de saber si `/bandera` es el producto o el idioma. Es la ambiguedad que arrastra Remix con `($lang)`, y resolverla pide restringir los valores del parametro, que es otra pieza. `[[...resto]]` tampoco existe: un catch-all ya casa cero segmentos.

  No cambia el matcher ni la prioridad: las dos rutas del mismo archivo tienen distinto numero de segmentos y nunca compiten, y frente a otras rutas la regla de siempre ya hace lo correcto, `/ingresar` (estatico) le gana a `/:lang` (dinamico) a igual profundidad.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox-vite-plugin-pages` | 0.3.0            | 0.4.0         |

## 0.6.1 (2026-08-31)

### Correcciones

- **`router`: una revalidacion pedida antes de la hidratacion se descartaba.** `revalidar()` resolvia como no-op si todavia no habia router registrado, que es la ventana entre que arranca `startRouter()` y termina el render inicial. Una escritura que caia ahi se guardaba pero la pantalla se quedaba con el dato viejo, sin error y sin señal. Ahora la peticion queda pendiente y corre en cuanto el router se registra. Un handler de React no puede caer en esa ventana (la hidratacion ocurre dentro del render que `startRouter()` espera), pero si lo que no depende de React: `visibilitychange`, un mensaje de websocket, codigo a nivel de modulo. En esa ventana la promesa resuelve antes que la revalidacion; encadenarla a una promesa de "router listo" colgaria para siempre si `startRouter()` nunca resuelve.

- **`RedirectResponse`: la marca tambien comprueba la forma.** Definir `Symbol.hasInstance` hizo que `instanceof` dejara de mirar la cadena de prototipos, asi que pasaba a ser cierto para cualquier objeto con la marca, literales incluidos: la clase validaba pertenencia, no forma. Un objeto marcado sin `location` producia el sobre igual, y peor de lo que parece, porque `c.json({ __redirect: undefined })` serializa a `{}`: el cliente no ve la clave, cae por la rama de datos planos y renderiza con `{}` sin redirigir ni fallar. Ahora la marca exige ademas que `location` sea un string, con lo que un objeto marcado y malformado es un error 500 normal en vez de un redirect fantasma.

### Packages

| Paquete                  | Version anterior | Nueva version |
| ------------------------ | ---------------- | ------------- |
| `@calumet/suamox`        | 0.2.11           | 0.2.12        |
| `@calumet/suamox-router` | 0.4.0            | 0.4.1         |

## 0.6.0 (2026-08-31)

### Features

- **`router`: `revalidar()` tambien se exporta del paquete.** Antes solo salia de la instancia que devuelve `startRouter()`, asi que llamarlo desde un componente obligaba a guardar esa instancia en un modulo aparte: cinco lineas de pegamento que toda app tenia que repetir. Ahora se importa directo y apunta al router activo:

  ```tsx
  import { revalidar } from "@calumet/suamox-router";

  await fetch("/api/portal/configuracion", { method: "PUT", body });
  await revalidar();
  ```

  Es la misma funcion que expone la instancia; `router.revalidar()` sigue existiendo. Sin router activo (SSR, o antes de que `startRouter()` resuelva) es un no-op que resuelve. `dispose()` suelta la referencia.

### Packages

| Paquete                  | Version anterior | Nueva version |
| ------------------------ | ---------------- | ------------- |
| `@calumet/suamox-router` | 0.3.1            | 0.4.0         |

## 0.5.1 (2026-08-31)

### Correcciones

- **`hono-adapter`: el endpoint `/__data` convertia cualquier redirect en un 500.** El `catch` comparaba el error contra la copia de `RedirectResponse` que importa el adaptador, pero el codigo de la aplicacion lanza la de su propia copia del modulo (en dev la resuelve el runner de Vite, en prod el bundle del servidor). Eran dos clases distintas y el `instanceof` daba falso, asi que una redireccion desde un loader o desde el middleware llegaba al router del cliente como `{"error":"Loader error"}` con 500: la primera carga redirigia y la navegacion siguiente no. `RedirectResponse` ahora se marca con `Symbol.for("suamox.RedirectResponse")` y resuelve `instanceof` por esa marca, asi que cualquier copia del modulo se reconoce. Se elimina el `RedirectResponse: mod.RedirectResponse ?? RedirectResponse` del entry del servidor, que existia por este mismo motivo y nadie leia.

- **`hono-adapter`: un `redirect()` lanzado desde el middleware daba 500.** Solo el endpoint `/__data` traducia la redireccion; los caminos de SSR y de las rutas de API la trataban como error. Los cuatro handlers (dev y prod) la traducen ahora: 302 en SSR y en API, sobre `{ __redirect }` en `/__data`.

- **`MiddlewareContext` recibe `pathname`.** En las peticiones a `/__data` la URL es `/__data` y la ruta pedida viaja en el parametro `path`, asi que un guardia escrito como `context.url.pathname.startsWith("/admin")` -- el ejemplo de la guia -- no se disparaba en ninguna navegacion del cliente y dejaba pasar la autorizacion. `context.pathname` trae la ruta de la pagina ya resuelta, sin `base`, y vale lo mismo en SSR, en `/__data` y en las rutas de API. `docs/guias/middleware.md` se actualizo para usarla y para explicar que se corta con `redirect()`, no devolviendo una `Response` 302 a mano (el `fetch` del router la sigue y recibe HTML).

- **`router`: un redirect interno ya no recarga la pagina entera.** Al recibir el sobre `{ __redirect }` el router hacia siempre `window.location.assign()`. Ahora, si el destino es una ruta del cliente (mismo origen, no SSG, no API), navega a ella sin recargar y reemplaza la entrada del historial, asi que el boton de atras no vuelve a la URL que redirige. Para cualquier otro destino sigue haciendo la carga completa, que es lo correcto. Las cadenas de redirects estan acotadas a 5.

Los dos paquetes del servidor se actualizan juntos: el adaptador pasa `pathname` y el runtime lo declara.

### Packages

| Paquete                        | Version anterior | Nueva version |
| ------------------------------ | ---------------- | ------------- |
| `@calumet/suamox`              | 0.2.10           | 0.2.11        |
| `@calumet/suamox-hono-adapter` | 0.4.1            | 0.4.2         |
| `@calumet/suamox-router`       | 0.3.0            | 0.3.1         |

## 0.5.0 (2026-08-31)

### Features

- **`router`: `revalidar()`.** El router expone `revalidar()` junto a `navigate()` y `dispose()`. Vuelve a ejecutar los loaders de la ruta activa, incluidos los de sus layouts, y actualiza lo que devuelve `useLoaderData()`. Antes, despues de una escritura la pantalla se quedaba con lo que trajo el loader y la unica salida era recargar entera.

  ```ts
  const { revalidar } = await startRouter({ routes });

  await fetch("/api/portal/configuracion", { method: "PUT", body });
  await revalidar();
  ```

  La promesa resuelve cuando la pantalla ya tiene los datos nuevos, asi que sirve para pintar un estado de pendiente. Si un loader falla, la promesa rechaza y los datos anteriores se quedan en pantalla. No toca la URL ni el historial y no hace scroll. El smart refetch de layouts (`stableLayouts`) no aplica: los loaders de los layouts se re-ejecutan tambien.

### Packages

| Paquete                  | Version anterior | Nueva version |
| ------------------------ | ---------------- | ------------- |
| `@calumet/suamox-router` | 0.2.8            | 0.3.0         |

## 0.4.1 (2026-08-06)

### Correcciones

- **`hono-adapter`: la ruta raiz se servia sin SSR.** El middleware que sirve los archivos de `public/` desde `dist/client` resolvia las rutas de directorio contra su indice, y Vite emite su `index.html` en ese mismo directorio. Una peticion a `/` daba con ese archivo y respondia antes de llegar al renderizador, asi que la raiz se entregaba como un cascaron vacio: sin SSR y, en rutas con `prerender`, sin su HTML prerenderizado. Las demas rutas nunca lo notaron porque no resuelven a ningun archivo y caen al renderizador. Ahora el middleware ignora las rutas de directorio.

## 0.4.0 (2026-07-20)

Actualizacion mayor del toolchain. Sin cambios en la API publica del framework.

### Dependencias

- **Vite 6 -> 8** (Rolldown/Oxc), **Vitest 2 -> 4**, **@vitejs/plugin-react 4 -> 6** (requiere Vite 8), **@hono/node-server 1 -> 2** (requiere Node >= 20).
- React 19.2, Hono 4.12, TypeScript 5.9.3 (unificado), tsup 8.5, Playwright 1.61, Prettier 3.9.

### Migracion a la Environment API

Se dejaron de usar las APIs de Vite que la Environment API reemplaza:

| Antes                        | Ahora                                         |
| ---------------------------- | --------------------------------------------- |
| `vite.ssrLoadModule(url)`    | `vite.environments.ssr.runner.import(url)`    |
| `vite.ssrFixStacktrace(err)` | (se elimina: el runner corrige los traces)    |
| `server.moduleGraph.*`       | `environment.moduleGraph.*` por entorno       |
| `vite.transformRequest(url)` | `vite.environments.client.transformRequest()` |
| `server.ws.send(...)`        | `server.environments.client.hot.send(...)`    |

El entorno SSR se detecta por duck typing; si no expone `runner` (p. ej. un runtime tipo Cloudflare Workers) se lanza un error explicito. Compatible con Vite 6, 7 y 8.

### Optimizaciones

- **Deteccion de exports con el parser Oxc (`parseSync`) en vez de es-module-lexer.** Corrige un bug: es-module-lexer no parsea `.tsx`, asi que la deteccion de `loader`/`getStaticPaths`/`prerender` caia a un regex con falsos positivos (reconocia `loader` en comentarios o strings). Se elimina `es-module-lexer` de las dependencias.
- **Guard client/server por entorno** via `this.environment.config.consumer` en vez de un `build.ssr` global.
- **CSS por pagina en dev**: se recorre el grafo del entorno SSR de la pagina renderizada e inyecta su CSS, no solo el global de `entry-client.tsx` (evita flash sin estilos). Solo dev.

### Compatibilidad

- **`peerDependencies` de vite ampliadas** en `suamox-vite-plugin-pages` y `suamox-hono-adapter`: `^6.0.0 || ^7.0.0 || ^8.0.0`.
- Los proyectos nuevos de `create-app` requieren **Node `^20.19.0 || >=22.12.0`** (el template usa Vite 8). Los proyectos existentes no se ven afectados hasta que suban Vite.

### Sin actualizar (deliberado)

- **TypeScript 7.0** (port a Go): rompe `tsup --dts` y `typescript-eslint` no lo soporta. Se mantiene 5.9.3 hasta TS 7.1.
- **ESLint 10**: `@calumet/elise-linter` arrastra `eslint-plugin-react@7.37.5`, incompatible con ESLint 10. Se mantiene ESLint 9.

### Bug Fixes

- `eslint.config.js` ahora ignora `coverage/` y `test-results/` (antes `pnpm lint` fallaba tras `pnpm test:coverage`).
- Eliminadas dos aserciones de tipo que `@types/node` volvio redundantes.

### Packages

| Paquete                             | Version anterior | Nueva version |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.2.9            | 0.2.10        |
| `@calumet/suamox-cli`               | 0.1.2            | 0.1.3         |
| `@calumet/suamox-create-app`        | 0.2.5            | 0.3.0         |
| `@calumet/suamox-head`              | 0.1.0            | 0.1.1         |
| `@calumet/suamox-hono-adapter`      | 0.3.0            | 0.4.0         |
| `@calumet/suamox-router`            | 0.2.7            | 0.2.8         |
| `@calumet/suamox-vite-plugin-pages` | 0.2.10           | 0.3.0         |

---

## 0.3.0 (2026-04-16)

### Breaking Changes

- **Middleware `next()` ahora ejecuta el pipeline real.** Antes `next()` devolvia `Response(null)` (un stub vacio) y el adapter ignoraba el return del middleware cuando `next()` era llamado. Ahora `next()` ejecuta loaders + `renderToString` + `generateHTML` y devuelve el `Response` con el HTML renderizado. El middleware puede leer, modificar o reemplazar ese response.
  - **Impacto**: middleware que llamaba `next()` y dependia de que el return fuera ignorado dejara de funcionar como antes. En la practica ningun middleware conocido depende de esto, ya que el return se descartaba silenciosamente.
  - **Migracion**: no se requieren cambios si el middleware ya retornaba `next()` directamente (`return next()`). Si el middleware retornaba algo distinto despues de llamar `next()`, ese valor ahora si se usa como response final.

- **`context.params` ahora contiene los params de la ruta.** Antes era siempre `{}`. El route matching se ejecuta antes del middleware para que `context.params` tenga los valores reales (e.g., `context.params.slug`). Middleware que parseaba params manualmente desde el pathname puede simplificarse.

### Features

- **Response wrapping en middleware**: el middleware puede llamar `next()`, leer el body con `response.clone().text()`, agregar headers, cachear el HTML, o reemplazar el response completo. Esto habilita caching de HTML renderizado a nivel de middleware sin forkear el adapter ni usar un reverse proxy externo.

### Packages

| Paquete                        | Version anterior | Nueva version |
| ------------------------------ | ---------------- | ------------- |
| `@calumet/suamox-hono-adapter` | 0.2.14           | 0.3.0         |

---

## 0.2.6 (2026-03-20)

### Security

- **Server code stripping**: durante el build del cliente, los archivos de pagina y layout dentro de `src/pages/` son reemplazados por un modulo proxy que solo re-exporta `default`, `prerender` y `csr`. Los exports `loader`, `getStaticPaths` y sus dependencias no entran al bundle del cliente. Usa el enfoque de Remix: query string `?__suamox-client-route` en el codegen + `transform` hook que parsea los exports ya transformados por Vite.
- **Convencion `.server.ts`**: archivos nombrados `*.server.{ts,tsx,js,jsx}` son bloqueados del bundle del cliente. Si codigo del cliente intenta importar un `.server.ts`, el build falla con un error explicito.

### Breaking Changes

- **`entry-server.tsx` debe usar `export *`**: el archivo `src/entry-server.tsx` ahora debe usar `export * from "virtual:pages/server"` en vez de named exports individuales. Esto es necesario para que el middleware (`onRequest`) y futuros exports del virtual module se propaguen al prod handler sin modificar el archivo manualmente cada vez. Proyectos existentes deben actualizar su `entry-server.tsx`.

### Bug Fixes

- **Router: click handler no interceptaba en dev**: los event listeners del router se registraban despues de `await renderLocation()` (hidratacion). En dev, la hidratacion es lenta (modulos bajo demanda via Vite) y los clicks ocurrian antes de que el handler existiera, causando full page reload en vez de SPA navigation. Ahora los listeners se registran antes de la hidratacion.
  - **Limitacion conocida**: si el usuario hace click antes de que la hidratacion termine, la navegacion se ejecuta sin que React haya hidratado el DOM. Esto puede causar un hydration mismatch momentaneo. En la practica es poco probable porque la hidratacion en dev toma ~200-500ms.
- **Middleware no se exportaba en prod**: `entry-server.tsx` no re-exportaba `onRequest` de `virtual:pages/server`, asi que el middleware no se cargaba en el prod handler. Cambiado a `export * from "virtual:pages/server"`.
- **Middleware path relativo en codegen**: el codegen usaba una ruta relativa (`../../src/middleware`) que no se resolvia desde virtual modules. Ahora usa la ruta absoluta del archivo detectado por el scanner.

### Packages

| Paquete                             | Nueva version |
| ----------------------------------- | ------------- |
| `@calumet/suamox-vite-plugin-pages` | 0.2.6         |
| `@calumet/suamox-router`            | 0.2.3         |
| `@calumet/suamox-create-app`        | 0.2.2         |

---

## 0.2.3 / 0.2.4 / 0.2.5 (2026-03-19)

### Features

- **Middleware**: soporte para `src/middleware.ts` con la funcion `onRequest(context, next)`. El middleware se ejecuta antes de los loaders en cada peticion, tanto SSR como `/__data`. Permite setear `context.locals` con datos transversales (auth, sesion, i18n) que los loaders reciben via `LoaderContext.locals`. El middleware puede cortar la peticion (short-circuit) retornando una respuesta sin llamar a `next()`. Solo se incluye en el server bundle, nunca en el cliente.
- **`LoaderContext.locals`**: todos los loaders (pagina y layout) ahora reciben `locals` en su contexto. `locals` nunca se serializa ni se envia al cliente.

### Packages

| Paquete                             | Nueva version |
| ----------------------------------- | ------------- |
| `@calumet/suamox`                   | 0.2.3         |
| `@calumet/suamox-vite-plugin-pages` | 0.2.5         |
| `@calumet/suamox-hono-adapter`      | 0.2.4         |

---

## 0.2.2 / 0.2.3 / 0.2.4 (2026-03-18)

### Features

- **Layout loaders**: los archivos `layout.tsx` ahora pueden exportar una funcion `loader()`. Cada layout obtiene su propio `LoaderDataContext.Provider`, por lo que `useLoaderData()` en un layout lee los datos de su propio loader, no del loader de la pagina hija. Esto elimina la necesidad de duplicar datos de layout en cada loader de pagina.
- **Smart refetch (stableLayouts)**: durante navegacion SPA entre paginas hermanas (mismo layout), el router detecta que layouts son estables y envia `stableLayouts` al servidor para evitar re-ejecutar sus loaders. Solo se re-ejecutan los loaders de segmentos que cambiaron, como hace Remix.
- **Route IDs opacos**: los layouts se identifican con IDs derivados de la ruta (`layout:root`, `layout:[lang]`, `layout:(admin)`) en vez de rutas del filesystem. Los file paths nunca se exponen al cliente.
- **`layoutInfos` en codegen**: el modulo virtual genera `layoutInfos` tanto para server (con loader) como para client (sin loader), permitiendo a `createPageElement` anidar providers correctamente.
- **Formato estructurado de datos**: `__INITIAL_DATA__` y `/__data` usan formato `{ page, layouts }` cuando hay layout loaders. Retrocompatible: sin layout loaders el formato es plano.
- **Base path support**: soporte para `vite.config.base`, stripBase en routing, SSG output paths, y navegacion client-side.

### Packages

| Paquete                             | Nueva version |
| ----------------------------------- | ------------- |
| `@calumet/suamox`                   | 0.2.2         |
| `@calumet/suamox-vite-plugin-pages` | 0.2.4         |
| `@calumet/suamox-router`            | 0.2.2         |
| `@calumet/suamox-hono-adapter`      | 0.2.3         |

## 0.2.0 (2026-03-16)

### Breaking Changes

- **Loaders y `getStaticPaths` son ahora server-only.** Ya no se ejecutan en el navegador durante navegación SPA. El código de loaders no se incluye en el bundle del cliente.
- **`virtual:pages/server`** es el nuevo módulo para el servidor. `entry-server.tsx` debe importar de `virtual:pages/server` en vez de `virtual:pages`.

### Features

- **Endpoint `/__data`**: durante navegación SPA, el router del cliente hace fetch a `GET /__data?path=/ruta` en vez de ejecutar el loader en el browser. El servidor ejecuta el loader y devuelve JSON. Esto resuelve problemas de CORS, variables de entorno inaccesibles y filtración de secretos al cliente.
- **Separación de módulos virtuales**: `virtual:pages` (cliente) no incluye `loader` ni `getStaticPaths`. `virtual:pages/server` (servidor) incluye todo.
- **`hasLoader` en RouteRecord**: el módulo cliente incluye un flag `hasLoader` para que el router sepa que debe hacer fetch al servidor.
- **Template `.gitignore`**: `create-suamox` ahora genera un `.gitignore` en proyectos nuevos.

### Packages

| Paquete                             | Versión anterior | Nueva versión |
| ----------------------------------- | ---------------- | ------------- |
| `@calumet/suamox`                   | 0.1.10           | 0.2.0         |
| `@calumet/suamox-vite-plugin-pages` | 0.1.9            | 0.2.0         |
| `@calumet/suamox-router`            | 0.1.6            | 0.2.0         |
| `@calumet/suamox-hono-adapter`      | 0.1.11           | 0.2.0         |
| `@calumet/suamox-create-app`        | 0.1.3            | 0.2.0         |

### Migration

En proyectos existentes, cambiar `entry-server.tsx`:

```diff
- export { routes } from "virtual:pages";
+ export { routes, renderPage, matchRoute, resolveRouteModule, RedirectResponse } from "virtual:pages/server";
```

No se requieren otros cambios. Los loaders siguen funcionando igual desde la perspectiva del desarrollador — la diferencia es que ahora se ejecutan exclusivamente en el servidor.

## 0.2.1 / 0.2.2 (2026-03-16)

### Bug Fixes

- **fix(codegen)**: coma faltante antes de `hasLoader` en el route object generado, causaba parse error en `virtual:pages/server`.
- **fix(hono-adapter)**: contexto React compartido entre adapter y páginas. El dev handler ahora carga `renderPage` via `vite.ssrLoadModule("@calumet/suamox")` para usar la misma instancia de `LoaderDataContext`. El prod handler usa las funciones re-exportadas desde el server entry.
- **fix(codegen)**: el módulo servidor re-exporta `renderPage`, `matchRoute`, `resolveRouteModule` y `RedirectResponse` desde `@calumet/suamox` para que el prod handler comparta la misma instancia con las páginas.

### Features

- **Tests e2e con Playwright**: suite completa que prueba SSR, `/__data`, SPA navigation, back navigation, `useLoaderData`, `useStaticProps`, y blog SSG. Se ejecutan contra dev y prod handlers.

### Packages

| Paquete                             | Nueva versión |
| ----------------------------------- | ------------- |
| `@calumet/suamox-vite-plugin-pages` | 0.2.2         |
| `@calumet/suamox-hono-adapter`      | 0.2.1         |
| `@calumet/suamox-create-app`        | 0.2.1         |
