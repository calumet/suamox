import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import type {
  ApiContext,
  LoaderContext,
  RenderOptions,
  RouteRecord,
  RenderResult,
} from "@calumet/suamox";
import {
  RedirectResponse,
  generateHTML,
  matchRoute,
  resolveRoutePathname,
  resolveRouteModule,
  serializeData,
  stripBase,
} from "@calumet/suamox";
import { renderPage, runWithActionContext } from "@calumet/suamox/server";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Context } from "hono";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { proxy as honoProxy } from "hono/proxy";
import pc from "picocolors";
import { normalizePath, type EnvironmentModuleNode, type ViteDevServer } from "vite";
import type { ModuleRunner } from "vite/module-runner";

/**
 * Espejo de `CLIENT_ROUTE_QUERY` de `@calumet/suamox-vite-plugin-pages`. No se importa
 * de ahi para no depender de un paquete de build desde el runtime; hay otra copia en
 * `ssr-runtime/src/ssg.ts`, y si cambia alla hay que cambiarla en las tres.
 */
const CLIENT_ROUTE_QUERY = "__suamox-client-route";

/**
 * La entrada del cliente es un modulo virtual del plugin. En desarrollo no hay
 * archivo que pedir, asi que se referencia por la URL con la que Vite sirve un
 * id virtual: `\0` va codificado como `__x00__`.
 */
const DEV_CLIENT_ENTRY_URL = "/@id/__x00__virtual:pages/client-entry";

/**
 * El path que recibe `vite.transformIndexHtml`. Vite lo decodifica para
 * nombrar el archivo HTML, y ante un `%` que no es UTF-8 valido lanza
 * `URIError`: una URL que no casa con ninguna ruta responderia 500 en
 * desarrollo en vez de su 404. Como el HTML aqui lo genera el runtime, el
 * nombre es solo una pista para los hooks; ante una ruta indecodificable
 * vale la raiz.
 */
export function indexHtmlPath(pathname: string): string {
  try {
    // El resultado importa: sin usarlo, el bundler descarta la llamada y el
    // catch nunca llega a correr en el dist
    const decoded = decodeURIComponent(pathname);
    return decoded === "" ? "/" : pathname;
  } catch {
    return "/";
  }
}

/** El HTML basico de un 500 no es ninguna ruta: hidratarlo pintaria encima la que casó */
const shouldHydrate = (result: RenderResult): boolean =>
  result.status < 500 || result.errorPage === true;

const errorRouteOf = (routes: RouteRecord[]): RouteRecord | undefined =>
  routes.find((route) => route.path === "/500");

/** Sin ruta que case se pinta `/404`: su guardia es la que corre, no ninguna */
const notFoundRouteOf = (routes: RouteRecord[]): RouteRecord | undefined =>
  routes.find((route) => route.path === "/404");

/** La marca le dice al router que hidrate `500.tsx` y no la ruta de la URL */
const rootHtml = (result: RenderResult): string =>
  `<div id="root"${result.errorPage ? " data-suamox-error" : ""}>${result.html}</div>`;

/** Respuesta de `/__data`, en el mismo formato que `window.__INITIAL_DATA__`. */
function dataResponse(c: Context, value: unknown): Response {
  return c.body(serializeData(value), 200, { "Content-Type": "application/json" });
}

/**
 * CSP para los scripts inline del SSR. Con `true` se genera un nonce por peticion, se
 * aplica a los scripts inline y se emite la cabecera con `script-src`.
 *
 * `directives` son **directivas adicionales**, no tokens de `script-src`: se unen con
 * `;`, asi que ahi va `object-src 'none'`, no `'strict-dynamic'`.
 */
export type CspOption = boolean | { directives?: string };

function createNonce(): string {
  return randomBytes(16).toString("base64");
}

/** `script-src` con el nonce de la peticion, mas las directivas que añada la app */
function cspHeader(nonce: string, csp: CspOption | undefined): string {
  const extra = typeof csp === "object" ? csp.directives : undefined;
  return [`script-src 'self' 'nonce-${nonce}'`, extra].filter(Boolean).join("; ");
}

export interface HonoAdapterOptions {
  csp?: CspOption;
  onRequest?: (c: Context) => void | Promise<void>;
  onBeforeRender?: (ctx: RenderOptions) => RenderOptions | Promise<RenderOptions>;
  onAfterRender?: (result: RenderResult) => RenderResult | Promise<RenderResult>;
  allowedHosts?: string[];
}

export type ProxyConfig = Record<string, string>;

export interface CreateServerOptions extends HonoAdapterOptions {
  port?: number;
  hostname?: string;
  clientDir?: string;
  serverEntry?: string;
  proxy?: ProxyConfig;
}

export interface DevHandlerOptions extends HonoAdapterOptions {
  vite: ViteDevServer;
}

export interface ProdHandlerOptions extends HonoAdapterOptions {
  clientDir?: string;
  serverEntry?: string;
  root?: string;
  staticDir?: string;
  base?: string;
  proxy?: ProxyConfig;
}

/** Lo que una app puede haber puesto en `server.hmr` de su `vite.config.ts` */
export type UserHmrConfig =
  | boolean
  | { port?: number; server?: unknown; [key: string]: unknown }
  | undefined;

/**
 * El `hmr` que el adaptador pasa a Vite en desarrollo, o `undefined` si no debe
 * tocar el de la app.
 *
 * Sin `hmr.server`, Vite abre su propio WebSocket en el puerto fijo `24678`, y
 * dos apps del mismo monorepo no pueden convivir en local. Con el servidor HTTP
 * de la app, el HMR viaja por su mismo puerto (`3000`, `3001`, …) y no hay
 * colision. Pero si la app ya fijo un `hmr.port` o un `hmr.server` propios, o
 * apago el HMR, eso manda: sobrescribirlo dejaria al cliente buscando el
 * WebSocket donde ya no esta.
 */
export function devHmrConfig(
  userHmr: UserHmrConfig,
  server: import("node:http").Server,
): Record<string, unknown> | undefined {
  if (userHmr === false) {
    return undefined;
  }
  if (typeof userHmr === "object" && (userHmr.port !== undefined || userHmr.server !== undefined)) {
    return undefined;
  }
  return { ...(typeof userHmr === "object" ? userHmr : {}), server };
}

const toFetchHeaders = (headers: IncomingHttpHeaders): Headers => {
  const mappedHeaders = new Headers();

  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === "string") {
      mappedHeaders.set(key, value);
      continue;
    }

    if (Array.isArray(value)) {
      for (const headerValue of value) {
        mappedHeaders.append(key, headerValue);
      }
    }
  }

  return mappedHeaders;
};

const methodSupportsRequestBody = (method: string): boolean => {
  const normalizedMethod = method.toUpperCase();
  return normalizedMethod !== "GET" && normalizedMethod !== "HEAD";
};

const toFetchRequest = (req: IncomingMessage, allowedHosts?: string[]): Request => {
  const method = req.method ?? "GET";
  const host = resolveHost(req.headers.host, allowedHosts);
  const requestUrl = `http://${host}${req.url || "/"}`;
  const init: RequestInit & { duplex?: "half"; body?: unknown } = {
    method,
    headers: toFetchHeaders(req.headers),
  };

  if (methodSupportsRequestBody(method)) {
    init.body = req;
    init.duplex = "half";
  }

  return new Request(requestUrl, init);
};

const isLocalhost = (hostname: string): boolean =>
  hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";

const extractHostname = (hostWithPort: string): string => {
  if (hostWithPort.startsWith("[")) {
    const closeBracket = hostWithPort.indexOf("]");
    return closeBracket > 0 ? hostWithPort.slice(1, closeBracket) : hostWithPort;
  }
  return hostWithPort.split(":")[0] ?? hostWithPort;
};

const matchAllowedHost = (hostname: string, allowedHosts: string[]): boolean =>
  allowedHosts.some((pattern) => {
    if (pattern.startsWith("*.")) {
      const domain = pattern.slice(2);
      return hostname === domain || hostname.endsWith(`.${domain}`);
    }
    return hostname === pattern;
  });

/**
 * Valida el Host header contra una lista de hosts permitidos.
 * Si no hay lista o el host no es válido, retorna "localhost".
 */
const resolveHost = (hostHeader: string | undefined, allowedHosts?: string[]): string => {
  const raw = hostHeader || "localhost";
  if (raw.includes("/") || raw.includes("\\")) {
    return "localhost";
  }
  const hostname = extractHostname(raw);
  if (isLocalhost(hostname)) {
    return raw;
  }
  if (!allowedHosts || allowedHosts.length === 0) {
    return "localhost";
  }
  return matchAllowedHost(hostname, allowedHosts) ? raw : "localhost";
};

/**
 * Extrae un origin seguro de un Request, validando contra allowedHosts.
 */
const resolveRequestOrigin = (request: Request, allowedHosts?: string[]): string => {
  const url = new URL(request.url);
  const validatedHost = resolveHost(url.host, allowedHosts);
  return `${url.protocol}//${validatedHost}`;
};

/**
 * La petición con la URL validada. Conserva método y cuerpo: sin ellos un `POST` llegaba al
 * middleware de producción como un `GET` vacío, mientras en dev llegaba completo.
 */
const toSafeRequest = (request: Request, safeUrl: URL): Request =>
  new Request(safeUrl, {
    method: request.method,
    headers: request.headers,
    body: methodSupportsRequestBody(request.method) ? request.body : undefined,
    duplex: "half",
  } as RequestInit & { duplex: "half" });

/**
 * Recolecta el CSS que importa un archivo ya renderizado, recorriendo
 * `importedModules` del grafo del entorno SSR y tomando las URLs `.css`, que
 * Vite sirve directamente como `<link>` en desarrollo.
 *
 * Postorden: un `@import` va antes que quien lo importa.
 *
 * Solo aplica a dev; en produccion el CSS lo emite el build del cliente.
 */
const collectPageCssFromSsrGraph = (vite: ViteDevServer, filePath: string): string[] => {
  const graph = vite.environments?.ssr?.moduleGraph;
  const mods = graph?.getModulesByFile(normalizePath(filePath));
  if (!mods) {
    return [];
  }

  const seen = new Set<EnvironmentModuleNode>();
  const css = new Set<string>();
  const walk = (mod: EnvironmentModuleNode): void => {
    if (seen.has(mod)) {
      return;
    }
    seen.add(mod);
    for (const dep of mod.importedModules) {
      walk(dep);
    }
    if (mod.url && /\.css($|\?)/.test(mod.url)) {
      css.add(mod.url);
    }
  };
  for (const mod of mods) {
    walk(mod);
  }

  return Array.from(css);
};

/**
 * Middleware function that can intercept and wrap the request/response pipeline.
 *
 * `context.locals` is shared by reference with the pipeline. Populate it
 * **before** calling `next()`, writes made after `next()` resolves will
 * mutate the same object the pipeline already consumed.
 *
 * `context.pathname` is the matched route without `base`, with the reroute
 * already applied, so a guard and the page that renders never disagree. Use it
 * to guard routes: on the `/__data` endpoint `url.pathname` is `/__data`, so a
 * guard reading `url` never fires during client-side navigation.
 *
 * Calling `next()` executes the full pipeline (loaders + render) and returns
 * the real `Response`. Not calling `next()` short-circuits the pipeline.
 *
 * On `/__actions/:id`, `context.action` names the action being called (`file` relative to
 * the project root, `name` of the export), so a guard can authorize per action.
 */
type MiddlewareFunction = (
  context: {
    request: Request;
    url: URL;
    pathname: string;
    params: Record<string, string>;
    locals: Record<string, unknown>;
    action?: ActionTarget;
  },
  next: () => Promise<Response>,
) => Response | Promise<Response>;

/**
 * Corre la cadena de middleware alrededor del pipeline: primero el global de
 * `src/middleware.ts` y despues los `middleware.ts` de la ruta, de la raiz de
 * `pages/` hacia su carpeta. Todos comparten el mismo `locals`.
 *
 * El que no llama a `next()` corta: el pipeline no llega a correr.
 */
const isResponseLike = (value: unknown): value is Response => {
  if (value instanceof Response) {
    return true;
  }
  const candidate = value as { status?: unknown; headers?: unknown } | null;
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    typeof candidate.status === "number" &&
    typeof candidate.headers === "object"
  );
};

/**
 * La cadena que el plugin dejo en la ruta. Paginas y rutas de API la traen igual.
 *
 * Lanza si una entrada no es funcion en vez de descartarla: eso pasa cuando el
 * `middleware.ts` no exporta `onRequest` con la forma esperada, y descartarla
 * dejaria la carpeta sin guardia en silencio. Es la garantia de verdad; el
 * chequeo del plugin en build es solo el aviso temprano.
 */
const routeMiddleware = (route: unknown): MiddlewareFunction[] => {
  const chain = (route as { middleware?: MiddlewareFunction[] } | undefined)?.middleware;
  if (!Array.isArray(chain)) {
    return [];
  }
  for (const fn of chain) {
    if (typeof fn !== "function") {
      const path = (route as { path?: string } | undefined)?.path ?? "unknown";
      throw new Error(
        `[suamox] Route "${path}" has a middleware that is not a function. ` +
          `A middleware file must export "onRequest" as a function.`,
      );
    }
  }
  return chain;
};

const runMiddleware = async (
  middlewares: ReadonlyArray<MiddlewareFunction | undefined>,
  request: Request,
  url: URL,
  pathname: string,
  params: Record<string, string>,
  pipeline: (locals: Record<string, unknown>) => Promise<Response>,
  action?: ActionTarget,
): Promise<Response> => {
  // `undefined` es "no hay middleware global", legitimo. Cualquier otra cosa que no
  // sea funcion es un `middleware.ts` mal escrito, y descartarla dejaria la ruta sin
  // guardia en silencio: es el fallo que todo esto existe para evitar
  const chain = middlewares.filter((fn): fn is MiddlewareFunction => {
    if (fn === undefined) {
      return false;
    }
    if (typeof fn !== "function") {
      throw new TypeError(
        '[suamox] A middleware file must export "onRequest" as a function, and one of ' +
          "them does not. The request was refused instead of served without it.",
      );
    }
    return true;
  });

  if (chain.length === 0) {
    return pipeline({});
  }

  const locals: Record<string, unknown> = {};
  const context = { request, url, pathname, params, locals, ...(action ? { action } : {}) };

  let reached = -1;
  let calledNextTwice = false;

  const dispatch = async (index: number): Promise<Response> => {
    // Llamar a `next()` dos veces correria los loaders y el render otra vez, en
    // silencio. Es lo que hacen Koa y Hono en este caso
    if (index <= reached) {
      calledNextTwice = true;
      throw new Error("[suamox] middleware called next() more than once");
    }
    reached = index;

    const fn = chain[index];
    if (!fn) {
      return pipeline(locals);
    }

    // El rechazo se marca como manejado: si el middleware no espera su segundo
    // `next()`, un rechazo huerfano tumbaria el proceso despues de responder
    const next = (): Promise<Response> => {
      const pending = dispatch(index + 1);
      pending.catch(() => {});
      return pending;
    };

    const result = await fn(context, next);
    // `instanceof` es por realm: una Response de undici o de un polyfill no lo
    // pasaria, y devolverla era valido antes
    if (!isResponseLike(result)) {
      throw new TypeError(
        "[suamox] middleware must return the Response from next(), or its own Response",
      );
    }
    return result;
  };

  const response = await dispatch(0);
  // Si alguien llamo a `next()` dos veces y se trago el rechazo, la peticion falla
  // igual: responder con normalidad esconderia que el pipeline corrio de mas
  if (calledNextTwice) {
    throw new Error("[suamox] middleware called next() more than once");
  }
  return response;
};

/**
 * Rechaza requests cross-origin al endpoint /__data usando Sec-Fetch-Site.
 * Retorna true si el request debe ser bloqueado.
 */
const isInvalidDataRequest = (c: Context): boolean => {
  const fetchSite = c.req.header("sec-fetch-site");
  return !!fetchSite && fetchSite !== "same-origin" && fetchSite !== "none";
};

type ActionFunction = (...args: unknown[]) => unknown;

/** La acción que se llama: `file` relativo a la raíz del proyecto y el nombre del export */
interface ActionTarget {
  file: string;
  name: string;
}

/** Lo que se sabe de una acción sin cargar su módulo */
interface ResolvedAction extends ActionTarget {
  load: () => Promise<unknown>;
}

/** Espejos de los de `@calumet/suamox-router`. Solo los pone el adaptador */
const ACTION_DATA_HEADER = "x-suamox-action";
const ACTION_REDIRECT_HEADER = "x-suamox-redirect";
const ACTION_REDIRECT_STATUS_HEADER = "x-suamox-redirect-status";

/** Una `x-suamox-*` que traiga el `Response` de un backend se haría pasar por las del adaptador */
const withoutFrameworkHeaders = (response: Response): Response => {
  const headers = new Headers(response.headers);
  const own = [...headers.keys()].filter((key) => key.startsWith("x-suamox-"));
  if (own.length === 0) {
    return response;
  }
  for (const key of own) {
    headers.delete(key);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

const ACTION_ID_PATTERN = /^[0-9a-f]{16}$/;

/**
 * Para lo que escribe, no basta con lo de `/__data`: sin `Sec-Fetch-Site` se exige un
 * `Origin` del mismo host, y sin ninguno de los dos se rechaza.
 */
const isSameOriginRequest = (c: Context): boolean => {
  const fetchSite = c.req.header("sec-fetch-site");
  if (fetchSite) {
    return fetchSite === "same-origin";
  }
  const origin = c.req.header("origin");
  if (!origin) {
    return false;
  }
  try {
    return new URL(origin).host === new URL(c.req.url).host;
  } catch {
    return false;
  }
};

/**
 * Una página recibe el cuerpo de un `POST`, y un formulario de otro sitio es una petición
 * simple: sin preflight y con la cookie. Lo que escribe a una página viene de ella misma;
 * un callback externo va a una ruta de API
 */
const isBlockedPageWrite = (c: Context): boolean =>
  methodSupportsRequestBody(c.req.method) && !isSameOriginRequest(c);

/** Un único `FormData`, o la lista de argumentos en JSON. Cualquier otra cosa es `null` */
const readActionArgs = async (c: Context): Promise<unknown[] | null> => {
  const contentType = c.req.header("content-type") ?? "";
  try {
    if (contentType.startsWith("multipart/form-data")) {
      return [await c.req.formData()];
    }
    if (contentType.startsWith("application/json")) {
      const args: unknown = await c.req.json();
      return Array.isArray(args) ? args : null;
    }
  } catch {
    return null;
  }
  return null;
};

/**
 * `POST /__actions/:id`, igual en dev y en prod. Corre el middleware global, no el de una
 * ruta: la acción no pertenece a ninguna. El guardia sabe cuál se llama por `context.action`.
 */
const handleAction = async (
  c: Context,
  resolveAction: (id: string) => Promise<ResolvedAction | undefined>,
  loadMiddleware: () => Promise<MiddlewareFunction | undefined>,
  allowedHosts: string[] | undefined,
): Promise<Response> => {
  if (!isSameOriginRequest(c)) {
    return c.json({ error: "Cross-origin request blocked" }, 403);
  }

  // `fetch` seguiría la redirección en silencio: un guardia que manda a `/login` haría
  // creer que la escritura salió bien. En cabeceras, que el cuerpo de una acción no puede poner
  const asRedirect = (location: string, status: number): Response =>
    new Response(null, {
      status: 204,
      headers: {
        [ACTION_REDIRECT_HEADER]: location,
        [ACTION_REDIRECT_STATUS_HEADER]: String(status),
      },
    });

  try {
    const id = c.req.param("id") ?? "";
    const target = ACTION_ID_PATTERN.test(id) ? await resolveAction(id) : undefined;
    if (!target) {
      return c.json({ error: "Action not found" }, 404);
    }

    const rawUrl = new URL(c.req.url);
    const url = new URL(
      `${resolveRequestOrigin(c.req.raw, allowedHosts)}${rawUrl.pathname}${rawUrl.search}`,
    );
    // Sin cuerpo: lo lee el adaptador para sacar los argumentos, así que las cabeceras que
    // lo describen ya no dirían la verdad si la petición se reenvía
    const headers = new Headers(c.req.raw.headers);
    for (const name of ["content-length", "content-type", "transfer-encoding"]) {
      headers.delete(name);
    }
    const request = new Request(url, { method: c.req.method, headers });

    const response = await runMiddleware(
      [await loadMiddleware()],
      request,
      url,
      url.pathname,
      {},
      async (locals) => {
        // Dentro del pipeline, como en `/__data`: si el guardia deniega, ni se lee el cuerpo
        // ni corren los efectos de nivel superior del módulo
        const action = (await target.load()) as ActionFunction | undefined;
        if (typeof action !== "function") {
          return c.json({ error: "Action not found" }, 404);
        }
        const args = await readActionArgs(c);
        if (!args) {
          return c.json({ error: "Invalid action arguments" }, 400);
        }

        const result = await runWithActionContext({ request, url, locals }, () => action(...args));
        // `instanceof` y no por forma: lo que devuelve un cliente HTTP también trae
        // `status` y `headers`, y se tomaría por la respuesta en vez de por los datos
        if (result instanceof Response) {
          return withoutFrameworkHeaders(result);
        }
        if (result === undefined) {
          return new Response(null, { status: 204 });
        }
        return c.body(serializeData(result), 200, {
          "Content-Type": "application/json",
          [ACTION_DATA_HEADER]: "1",
        });
      },
      { file: target.file, name: target.name },
    );
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      return asRedirect(location, response.status);
    }
    return response;
  } catch (error) {
    if (error instanceof RedirectResponse) {
      return asRedirect(error.location, error.status);
    }
    console.error(pc.red("[Action Error]"), error);
    return c.json({ error: "Internal server error" }, 500);
  }
};

const DEFAULT_SERVER_ENTRY = "dist/server/entry-server.js";

/** El `base` como prefijo de URL: sin barra final, y vacío en la raíz */
const basePrefix = (base: string): string => base.replace(/\/+$/, "");

/**
 * Crea una app de Hono con soporte SSR
 */
export function createHonoApp(_options: HonoAdapterOptions = {}): Hono {
  const app = new Hono();

  app.use("*", bodyLimit({ maxSize: 1024 * 1024 }));
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "SAMEORIGIN");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  });

  // Endpoint de health check
  app.get("/health", (c) => {
    return c.json({ status: "ok" });
  });

  return app;
}

/**
 * Crea e inicia un servidor (dev o prod según NODE_ENV)
 */
export async function createServer(options: CreateServerOptions): Promise<void> {
  const { port = 3000, hostname, ...adapterOptions } = options;
  const isProd = process.env.NODE_ENV === "production";

  if (isProd) {
    // Modo producción: usar serve estándar
    const { serve } = await import("@hono/node-server");
    // El `base` de la config de Vite viaja en el bundle del servidor, como en dev
    const entryURL = pathToFileURL(
      resolve(process.cwd(), adapterOptions.serverEntry ?? DEFAULT_SERVER_ENTRY),
    ).href;
    const { base } = (await import(entryURL)) as { base?: string };
    const app = createProdHandler({ ...adapterOptions, base });
    if (hostname) {
      console.log(`Production server running at http://${hostname}:${port}`);
      serve({ fetch: app.fetch, port, hostname });
    } else {
      console.log(`Production server running at http://localhost:${port}`);
      serve({ fetch: app.fetch, port });
    }
  } else {
    // Modo desarrollo: integrar middleware de Vite
    const { createServer: createViteServer, loadConfigFromFile } = await import("vite");
    const { createServer: createNodeServer } = await import("node:http");

    // El servidor HTTP nace antes que el de Vite para poder prestarle el puerto
    // al HMR (ver `devHmrConfig`): el listener se adjunta despues, cuando Vite
    // ya existe. Leer la config aqui es tambien lo que hace la CLI con el `.env`
    const server = createNodeServer();
    const loadedConfig = await loadConfigFromFile(
      { command: "serve", mode: "development" },
      undefined,
      process.cwd(),
      "silent",
    );
    const hmr = devHmrConfig(loadedConfig?.config?.server?.hmr as UserHmrConfig, server);

    const vite = await createViteServer({
      server: { middlewareMode: true, ...(hmr ? { hmr } : {}) },
      appType: "custom",
    });

    const app = createDevHandler({ vite, ...adapterOptions });

    // El servidor HTTP usa el middleware de Vite y, si no lo maneja, Hono
    server.on("request", (req, res) => {
      // Intentar primero el middleware de Vite
      vite.middlewares(req, res, async () => {
        // Si Vite no lo maneja, usar Hono
        const request = toFetchRequest(req, options.allowedHosts);

        const response = await app.fetch(request);
        res.writeHead(response.status, Object.fromEntries(response.headers.entries()));

        if (response.body) {
          const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
          const pump = async (): Promise<void> => {
            const readResult = await reader.read();
            if (readResult.done || !readResult.value) {
              res.end();
              return;
            }
            res.write(readResult.value);
            return pump();
          };
          await pump();
        } else {
          res.end();
        }
      });
    });

    // Como Vite: en dev solo localhost, salvo que se pida otra interfaz. Desde la red local
    // se podrían llamar las acciones con las credenciales de desarrollo
    const devHostname = hostname ?? "localhost";
    server.listen(port, devHostname);
    console.log(`Development server running at http://${devHostname}:${port}`);
  }
}

/**
 * Obtiene el module runner del entorno SSR de Vite.
 *
 * Reemplaza a `vite.ssrLoadModule()`, que la Environment API deja obsoleto.
 * Disponible desde Vite 6: `defaultCreateDevEnvironment()` ya construye un
 * `RunnableDevEnvironment` para todo entorno que no sea el cliente.
 *
 * Se detecta por duck typing en vez de con `isRunnableDevEnvironment()` porque
 * ese guard usa `instanceof`, lo que impediria inyectar un servidor de prueba.
 *
 * El caso realista de fallo no es una version vieja de Vite sino un entorno SSR
 * no ejecutable en proceso: si el usuario configura un runtime tipo Cloudflare
 * Workers, ese entorno no expone `runner` y el render debe fallar con un
 * mensaje claro en vez de un `TypeError` dentro del framework.
 */
const ssrRunner = (vite: ViteDevServer): ModuleRunner => {
  const environment = vite.environments?.ssr as unknown as { runner?: ModuleRunner } | undefined;
  const runner = environment?.runner;

  if (!runner || typeof runner.import !== "function") {
    throw new Error(
      "[suamox] El entorno SSR de Vite no expone un module runner. " +
        "El adapter de Hono renderiza en el mismo proceso que Vite, asi que " +
        "requiere un RunnableDevEnvironment (el que Vite crea por defecto). " +
        "Si configuraste un runtime externo (Cloudflare Workers, workerd, etc.) " +
        "ese entorno no es compatible con este adapter.",
    );
  }

  return runner;
};

/**
 * Crea el handler de desarrollo con integración de Vite
 */
export function createDevHandler(options: DevHandlerOptions): Hono {
  const { vite, onRequest, onBeforeRender, onAfterRender } = options;
  const app = createHonoApp(options);
  // Las rutas del framework cuelgan del `base`, igual que las que Vite sirve antes que esta app
  const prefix = basePrefix(vite.config?.base ?? "/");
  const routes = prefix ? app.basePath(prefix) : app;

  // Carga @calumet/suamox a través de Vite para compartir la misma instancia
  // de contextos React (LoaderDataContext, StaticPropsContext) con las páginas.
  const loadRuntime = () =>
    ssrRunner(vite).import<typeof import("@calumet/suamox")>("@calumet/suamox");

  // `renderPage` vive aparte para que `react-dom/server` no llegue al bundle del
  // navegador, pero tiene que salir del mismo runner por la misma razon
  const loadServerRuntime = () =>
    ssrRunner(vite).import<typeof import("@calumet/suamox/server")>("@calumet/suamox/server");

  const loadMiddleware = async (): Promise<MiddlewareFunction | undefined> => {
    const mod = await ssrRunner(vite).import<{ onRequest?: MiddlewareFunction }>(
      "virtual:pages/server",
    );
    return mod.onRequest;
  };

  // API routes handler (dev)
  routes.all("/api/*", async (c) => {
    try {
      const runtime = await loadRuntime();
      const routesModule = await ssrRunner(vite).import<{
        routes: RouteRecord[];
        apiRoutes?: Array<{
          path: string;
          methods: Record<string, (ctx: ApiContext) => Response | Promise<Response>>;
          params: string[];
          isCatchAll: boolean;
          isIndex: boolean;
          priority: number;
        }>;
        base?: string;
      }>("virtual:pages/server");

      const apiRoutes = routesModule.apiRoutes;
      if (!apiRoutes || apiRoutes.length === 0) {
        return c.notFound();
      }

      const base = routesModule.base ?? "/";
      const url = new URL(c.req.url);
      const strippedPathname = stripBase(url.pathname, base);

      const match = runtime.matchRoute(apiRoutes as unknown as RouteRecord[], strippedPathname);
      if (!match) return c.notFound();

      const middlewareFn = await loadMiddleware();
      return await runMiddleware(
        [middlewareFn, ...routeMiddleware(match?.route)],
        c.req.raw,
        url,
        resolveRoutePathname(strippedPathname),
        match.params,
        async (locals) => {
          const method = c.req.method.toUpperCase();
          const apiRoute = match.route as unknown as {
            methods: Record<string, (ctx: ApiContext) => Response | Promise<Response>>;
          };
          const handler = apiRoute.methods[method];
          if (!handler) {
            return new Response("Method Not Allowed", {
              status: 405,
              headers: { Allow: Object.keys(apiRoute.methods).join(", ") },
            });
          }

          return handler({
            request: c.req.raw,
            url,
            params: match.params,
            query: url.searchParams,
            locals,
          });
        },
      );
    } catch (error) {
      if (error instanceof RedirectResponse) {
        return c.redirect(error.location, error.status as 301 | 302 | 303 | 307 | 308);
      }
      console.error(pc.red("[API Route Error]"), error);
      return c.json({ error: "Internal server error" }, 500);
    }
  });

  // Endpoint de datos para client-side navigation
  routes.get("/__data", async (c) => {
    if (isInvalidDataRequest(c)) {
      return c.json({ error: "Cross-origin request blocked" }, 403);
    }

    const path = c.req.query("path");
    if (!path) {
      return c.json({ error: "Missing path parameter" }, 400);
    }
    if (!path.startsWith("/") || path.startsWith("//")) {
      return c.json({ error: "Invalid path parameter" }, 400);
    }

    try {
      const runtime = await loadRuntime();
      const routesModule = await ssrRunner(vite).import<{
        routes: RouteRecord[];
        base?: string;
      }>("virtual:pages/server");
      const routes = routesModule.routes;
      const routeBase = routesModule.base ?? "/";
      const strippedPathname = stripBase(path, routeBase);

      const match = runtime.matchRoute(routes, strippedPathname);
      if (!match) {
        return c.json(null, 404);
      }

      // Ejecutar middleware y pipeline de datos
      const middlewareFn = await loadMiddleware();
      const reqUrl = new URL(c.req.url);
      return await runMiddleware(
        [middlewareFn, ...routeMiddleware(match?.route)],
        c.req.raw,
        reqUrl,
        resolveRoutePathname(strippedPathname),
        match.params,
        async (locals) => {
          // Dentro del pipeline: cargar el modulo de la pagina antes correria sus
          // efectos de nivel superior en una peticion que el guardia va a denegar
          const resolved = await runtime.resolveRouteModule(match.route);
          // Una ruta csr no corre loaders: si aqui los corriera, la pagina
          // renderizaria distinto segun se llegue por navegacion o por URL directa.
          // El viaje a /__data de una ruta csr existe solo para correr el guardia
          if (resolved.csr) {
            return dataResponse(c, null);
          }
          const loaderUrl = new URL(path, reqUrl.origin);
          reqUrl.searchParams.forEach((value, key) => {
            if (key !== "path" && key !== "stableLayouts") {
              loaderUrl.searchParams.append(key, value);
            }
          });

          const loaderContext: LoaderContext = {
            request: c.req.raw,
            url: loaderUrl,
            params: match.params,
            query: loaderUrl.searchParams,
            locals,
          };

          // Layout loaders + page loader en paralelo
          const layoutInfos = resolved.layoutInfos;
          const hasLayoutLoaders = layoutInfos?.some((li: { loader?: unknown }) => li.loader);

          if (hasLayoutLoaders) {
            const stableParam = c.req.query("stableLayouts");
            const validIds = new Set(layoutInfos!.map((li: { routeId: string }) => li.routeId));
            const stableSet = stableParam
              ? new Set(stableParam.split(",").filter((id) => validIds.has(id)))
              : new Set<string>();

            // Un layout estable no sale en la respuesta. Mandarlo como `null`
            // lo haria indistinguible de un loader que corrio y devolvio `null`,
            // y el cliente rellenaria ese con datos de la ruta anterior
            const layoutPromises = layoutInfos!
              .filter(
                (info: { loader?: unknown; routeId: string }) =>
                  !!info.loader && !stableSet.has(info.routeId),
              )
              .map(async (info) => ({
                routeId: info.routeId,
                data: await info.loader!(loaderContext),
              }));

            const pagePromise = resolved.loader
              ? resolved.loader(loaderContext)
              : Promise.resolve(null);

            const [layoutResults, pageData] = await Promise.all([
              Promise.all(layoutPromises),
              pagePromise,
            ]);

            const layouts: Record<string, unknown> = {};
            for (const result of layoutResults) {
              layouts[result.routeId] = result.data;
            }

            return dataResponse(c, { page: pageData, layouts });
          }

          // Legacy: sin layout loaders
          if (!resolved.loader) {
            return dataResponse(c, null);
          }
          const data = await resolved.loader(loaderContext);
          return dataResponse(c, data);
        },
      );
    } catch (error) {
      if (error instanceof RedirectResponse) {
        return dataResponse(c, { __redirect: error.location, __status: error.status });
      }
      console.error(pc.red("[Data Endpoint Error]"), error);
      return c.json({ error: "Loader error" }, 500);
    }
  });

  // En dev la tabla de acciones la lleva el plugin, que la llena según transforma archivos
  const resolveDevAction = async (id: string): Promise<ResolvedAction | undefined> => {
    const plugin = vite.config?.plugins?.find((p) => p.name === "suamox:pages");
    const target = (
      plugin?.api as
        | {
            resolveAction?: (
              id: string,
            ) => { file: string; path: string; name: string } | undefined;
          }
        | undefined
    )?.resolveAction?.(id);
    if (!target) {
      return undefined;
    }
    return {
      file: target.file,
      name: target.name,
      load: async () =>
        (await ssrRunner(vite).import<Record<string, unknown>>(target.path))[target.name],
    };
  };

  routes.post("/__actions/:id", (c) =>
    handleAction(c, resolveDevAction, loadMiddleware, options.allowedHosts),
  );

  // Handler SSR para páginas (el middleware de Vite se maneja en createServer)
  routes.use("*", async (c) => {
    if (isBlockedPageWrite(c)) {
      return c.text("Cross-origin request blocked", 403);
    }
    const url = new URL(c.req.url);

    try {
      // Ejecutar hook onRequest
      if (onRequest) {
        await onRequest(c);
      }

      // Cargar runtime y rutas a través de Vite para compartir instancias de contexto
      const runtime = await loadRuntime();
      const routesModule = await ssrRunner(vite).import<{
        routes: RouteRecord[];
        base?: string;
      }>("virtual:pages/server");
      const routes = routesModule.routes;
      const base = routesModule.base ?? "/";
      const strippedPathname = stripBase(url.pathname, base);
      const match = runtime.matchRoute(routes, strippedPathname);

      // Ejecutar middleware de usuario y pipeline SSR
      const middlewareFn = await loadMiddleware();
      return await runMiddleware(
        [middlewareFn, ...routeMiddleware(match?.route ?? notFoundRouteOf(routes))],
        c.req.raw,
        url,
        resolveRoutePathname(strippedPathname),
        match?.params ?? {},
        async (locals) => {
          // Resolver módulo de ruta para detectar prerender y getStaticPaths
          let staticProps: Record<string, unknown> | undefined;
          let isPrerender = false;
          if (match) {
            const resolved = await runtime.resolveRouteModule(match.route);
            isPrerender = resolved.prerender === true;
            if (resolved.getStaticPaths) {
              const entries = await resolved.getStaticPaths();
              const entry = entries.find((e) =>
                Object.entries(match.params).every(([k, v]) => e.params[k] === v),
              );
              if (entry?.props) {
                staticProps = entry.props;
              }
            }
          }

          // Ejecutar hook onBeforeRender
          let renderContext: RenderOptions = {
            pathname: strippedPathname,
            request: c.req.raw,
            routes,
            props: staticProps,
            locals,
          };
          if (onBeforeRender) {
            renderContext = await onBeforeRender(renderContext);
          }

          // Renderizar página
          const serverRuntime = await loadServerRuntime();
          let result = await serverRuntime.renderPage(renderContext);

          // Ejecutar hook onAfterRender
          if (onAfterRender) {
            result = await onAfterRender(result);
          }

          if (result.redirectTo) {
            return c.redirect(result.redirectTo, result.status as 301 | 302 | 303 | 307 | 308);
          }

          // Pagina y layouts por separado: un layout no cuelga del grafo de la
          // pagina, son hermanos que compone el runtime. El CSS global vive en el
          // layout raiz, asi que sin recorrerlos no habria estilos en desarrollo
          const renderedRoute = result.errorPage ? errorRouteOf(routes) : match?.route;
          const cssFiles = renderedRoute
            ? [renderedRoute.filePath, ...(renderedRoute.layoutFilePaths ?? [])]
            : [];
          const devCssLinks = Array.from(
            new Set(cssFiles.flatMap((file) => collectPageCssFromSsrGraph(vite, file))),
          );

          const hydrate = !isPrerender && shouldHydrate(result);
          const clientEntry = hydrate ? [DEV_CLIENT_ENTRY_URL] : [];

          // Los scripts inline no entran aca: van despues de
          // `transformIndexHtml`, porque el pase del nonce tiene que alcanzar
          // antes al preambulo que inyecta Vite
          const template = await vite.transformIndexHtml(
            indexHtmlPath(url.pathname),
            generateHTML({
              html: rootHtml(result),
              head: result.head,
              styles: devCssLinks,
              scripts: clientEntry,
              preloadScripts: clientEntry,
              scriptPlacement: "head",
              includeInitialDataScript: false,
              lang: result.lang,
            }),
          );

          // Los scripts de useClientValue van antes que los datos: parchean el DOM
          // en cuanto el parser los alcanza, sin esperar a la hidratacion
          let finalHtml = template;
          const nonceDev = options.csp ? createNonce() : undefined;
          const nonceAttr = nonceDev ? ` nonce="${nonceDev}"` : "";

          // Vite inyecta su preambulo inline (el de @vitejs/plugin-react) sin nonce, y
          // la propia cabecera lo bloquearia: React no llegaria a montar. Se le pone a
          // todo script inline que aun no lo tenga.
          if (nonceDev) {
            finalHtml = finalHtml.replace(
              /<script(?![^>]*\bnonce=)(?![^>]*\bsrc=)/g,
              () => `<script nonce="${nonceDev}"`,
            );
          }
          if (nonceDev) {
            c.header("Content-Security-Policy", cspHeader(nonceDev, options.csp));
          }

          // Los scripts de useClientValue van antes que los datos: parchean el DOM en
          // cuanto el parser los alcanza, sin esperar a la hidratacion.
          const inline = (result.prehydrateScripts ?? []).map(
            (code) => `<script${nonceAttr}>${code}</script>`,
          );

          // Inyectar datos iniciales solo para rutas con hidratación
          if (hydrate) {
            const initialDataPayload = result.layoutData
              ? { page: result.initialData ?? null, layouts: result.layoutData }
              : (result.initialData ?? null);
            const serializedData = serializeData(initialDataPayload);
            inline.push(
              `<script${nonceAttr}>window.__INITIAL_DATA__ = ${serializedData};</script>`,
            );
          }

          // Una sola insercion, y en el ultimo `</body>`: el codigo del desarrollador
          // puede contener esa cadena, y buscar la primera aparicion metia el bloque
          // dentro de su propio script
          if (inline.length > 0) {
            const cierre = finalHtml.lastIndexOf("</body>");
            finalHtml =
              cierre === -1
                ? finalHtml + inline.join("")
                : finalHtml.slice(0, cierre) + inline.join("") + finalHtml.slice(cierre);
          }

          return c.html(finalHtml, result.status as 200 | 404 | 500);
        },
      );
    } catch (error) {
      if (error instanceof RedirectResponse) {
        return c.redirect(error.location, error.status as 301 | 302 | 303 | 307 | 308);
      }
      console.error(pc.red("[SSR Error]"), error);

      return c.html("<h1>500 - Internal Server Error</h1>", 500);
    }
  });

  return app;
}

/**
 * Crea el handler de producción para servir assets compilados
 */
export function createProdHandler(options: ProdHandlerOptions): Hono {
  const {
    clientDir = "dist/client",
    serverEntry = DEFAULT_SERVER_ENTRY,
    onRequest,
    onBeforeRender,
    onAfterRender,
    root = process.cwd(),
    staticDir = "dist/static",
    base: rawBase = "/",
    allowedHosts,
    proxy,
  } = options;

  const app = createHonoApp(options);
  // Todo lo del framework (assets, API, `/__data`, acciones, páginas) cuelga del `base`.
  // El proxy no: sus rutas las escribe la aplicación tal cual
  const prefix = basePrefix(rawBase);
  // Como lo normaliza el plugin: `stripBase` no espera la barra final
  const base = prefix || "/";
  const routes = prefix ? app.basePath(prefix) : app;

  // Proxy reverso: reenvía rutas configuradas al backend
  if (proxy) {
    for (const [path, target] of Object.entries(proxy)) {
      const targetOrigin = new URL(target).origin;

      const handler = (c: Context) => {
        const url = new URL(c.req.url);
        return honoProxy(`${targetOrigin}${url.pathname}${url.search}`, {
          ...c.req,
          headers: c.req.header(),
        });
      };

      app.all(`${path}`, handler);
      app.all(`${path}/*`, handler);
    }
  }

  // Convertir el path relativo del entry del servidor a URL absoluta para import dinámico
  const serverEntryPath = resolve(root, serverEntry);
  const serverEntryURL = pathToFileURL(serverEntryPath).href;

  const staticRoot = resolve(root, staticDir);
  const staticFallbackEnabled = staticRoot.length > 0;

  // Leer el manifest de Vite para obtener nombres de assets con hash
  // Fuera del directorio que se sirve. El sitio de Vite queda de respaldo, para
  // un build hecho con un plugin anterior
  const resolvedClientDir = resolve(root, clientDir);
  const manifestPath = [
    resolve(resolvedClientDir, "..", ".vite", "manifest.json"),
    resolve(resolvedClientDir, ".vite", "manifest.json"),
  ].find((candidate) => existsSync(candidate));
  type ManifestEntry = {
    file: string;
    css?: string[];
    assets?: string[];
    imports?: string[];
    dynamicImports?: string[];
    isEntry?: boolean;
  };
  type Manifest = Record<string, ManifestEntry>;
  let manifest: Manifest = {};
  try {
    manifest = manifestPath ? (JSON.parse(readFileSync(manifestPath, "utf-8")) as Manifest) : {};
  } catch {
    console.warn("[Hono Adapter] Could not read Vite manifest, client assets may not load");
  }

  // `isEntry` y no la clave: Vite la documenta como el discriminante, y la clave
  // depende de que modulo sea la entrada. Antes, una entrada que no apareciera
  // servia un script inventado y la pagina salia sin hidratar, en silencio.
  //
  // Se resuelve al servir y no al arrancar: una ruta prerenderizada no lleva
  // scripts de cliente, asi que un despliegue de solo HTML estatico no tiene por
  // que fallar por una entrada que nunca va a pedir.
  const entryKey = Object.keys(manifest).find((key) => manifest[key]?.isEntry);
  const entryChunk = entryKey ? manifest[entryKey] : undefined;
  const entryClientScript = (): string => {
    if (!entryChunk) {
      throw new Error(
        "[suamox] El manifest del cliente no declara ninguna entrada, asi que la " +
          "pagina saldria sin hidratar. Corre el build del cliente antes de arrancar.",
      );
    }
    return `${prefix}/${entryChunk.file}`;
  };

  const toManifestKey = (filePath: string): string | null => {
    const relativePath = relative(root, filePath).replace(/\\/g, "/");
    if (relativePath.startsWith("..") || isAbsolute(relativePath)) {
      return null;
    }
    // El build del cliente importa paginas y layouts con el query de stripping, asi
    // que el manifest las indexa con el query incluido
    return `${relativePath}?${CLIENT_ROUTE_QUERY}`;
  };

  const isScriptAsset = (filePath: string): boolean => {
    return filePath.endsWith(".js") || filePath.endsWith(".mjs");
  };

  // Recibe la ruta ya casada, no la casa: el `matchRoute` de este modulo no es
  // el mismo que el del bundle del servidor, y con un reroute resolverian distinto
  const collectManifestAssets = (
    route: RouteRecord | undefined,
    fontFilter: RegExp | undefined,
  ): { preloadScripts: string[]; preloadFonts: string[]; styles: string[] } => {
    const preloadScripts = new Set<string>();
    const preloadFonts = new Set<string>();
    const styles = new Set<string>();

    const visited = new Set<string>();
    const visit = (key: string): void => {
      if (visited.has(key)) {
        return;
      }
      visited.add(key);
      const entry = manifest[key];
      if (!entry) {
        return;
      }

      if (entry.file && isScriptAsset(entry.file)) {
        const href = `${prefix}/${entry.file}`;
        preloadScripts.add(href);
      }
      for (const cssPath of entry.css ?? []) {
        styles.add(`${prefix}/${cssPath}`);
      }
      for (const asset of entry.assets ?? []) {
        if (fontFilter?.test(asset) && /\.(woff2?|ttf|otf)$/.test(asset)) {
          preloadFonts.add(`${prefix}/${asset}`);
        }
      }
      for (const importKey of entry.imports ?? []) {
        visit(importKey);
      }
    };

    if (entryKey) {
      visit(entryKey);
    }

    const routeKey = route?.filePath ? toManifestKey(route.filePath) : null;
    if (routeKey) {
      visit(routeKey);
    }

    for (const layoutPath of route?.layoutFilePaths ?? []) {
      const layoutKey = toManifestKey(layoutPath);
      if (layoutKey) {
        visit(layoutKey);
      }
    }

    return {
      preloadScripts: Array.from(preloadScripts),
      preloadFonts: Array.from(preloadFonts),
      styles: Array.from(styles),
    };
  };

  // Servir assets estáticos desde el directorio de build del cliente. En disco no llevan el base
  const withoutBase = (path: string): string => stripBase(path, base);
  const assetHandler = serveStatic({ root: clientDir, rewriteRequestPath: withoutBase }) as (
    c: Context,
    next: () => Promise<void>,
  ) => Promise<Response | void>;
  // Vite pone hash a todo lo que emite en `assetsDir`.
  routes.use("/assets/*", async (c, next) => {
    const response = await assetHandler(c, next);
    if (response?.ok) {
      response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    }
    return response;
  });
  /* Servir archivos de public/ que Vite copia a clientDir (img, fonts, etc.).

     Las rutas de directorio se saltan. Vite emite su `index.html` en este mismo
     directorio, y servirlo como índice de `/` responde antes de llegar al
     renderizador: la raíz se queda sin SSR y sin su HTML prerenderizado. El
     resto de las rutas nunca lo notaron porque no resuelven a ningún archivo y
     caen a `next()`. */
  const publicHandler = serveStatic({ root: clientDir, rewriteRequestPath: withoutBase }) as (
    c: Context,
    next: () => Promise<void>,
  ) => Promise<Response | void>;
  routes.use("*", async (c, next) => {
    // `/base` sin barra es la raíz de la app, no el directorio de `index.html`
    if (c.req.path.endsWith("/") || c.req.path === prefix) {
      return next();
    }
    return publicHandler(c, next);
  });

  if (staticFallbackEnabled) {
    routes.use("/client/*", serveStatic({ root: staticDir, rewriteRequestPath: withoutBase }));
  }

  const resolveStaticHtmlPath = (pathname: string): string | null => {
    const normalizedPath = pathname === "/" ? "" : pathname;
    const candidatePath = resolve(staticRoot, `.${normalizedPath}`, "index.html");
    const relativePath = relative(staticRoot, candidatePath);

    if (relativePath.startsWith("..") || isAbsolute(relativePath)) {
      return null;
    }

    return candidatePath;
  };

  const readStaticHtml = async (pathname: string): Promise<string | null> => {
    if (!staticFallbackEnabled) {
      return null;
    }

    const filePath = resolveStaticHtmlPath(pathname);
    if (!filePath) {
      return null;
    }

    try {
      return await readFile(filePath, "utf-8");
    } catch {
      return null;
    }
  };

  // Carga el runtime desde el server entry para compartir la misma instancia
  // de contextos React (LoaderDataContext, StaticPropsContext) con las páginas.
  type ApiRouteEntry = {
    path: string;
    methods: Record<string, (ctx: ApiContext) => Response | Promise<Response>>;
    params: string[];
    isCatchAll: boolean;
    isIndex: boolean;
    priority: number;
    middleware?: MiddlewareFunction[];
  };

  type ServerEntryRuntime = {
    routes: RouteRecord[];
    apiRoutes?: ApiRouteEntry[];
    renderPage: typeof renderPage;
    matchRoute: typeof matchRoute;
    resolveRouteModule: typeof resolveRouteModule;
    onRequest?: MiddlewareFunction;
    preloadFonts?: RegExp;
    actions?: Record<string, ResolvedAction>;
  };

  const loadServerEntry = async (): Promise<ServerEntryRuntime> => {
    // El entry construido es un `any`: nada comprueba su forma, solo el guardia de abajo
    const serverModule = await import(serverEntryURL);
    const routes = serverModule.routes as RouteRecord[];
    if (!routes) {
      throw new Error("Server entry must export routes");
    }
    const mod = serverModule as Record<string, unknown>;
    return {
      routes,
      apiRoutes: mod.apiRoutes as ApiRouteEntry[] | undefined,
      renderPage: (mod.renderPage as typeof renderPage) ?? renderPage,
      matchRoute: (mod.matchRoute as typeof matchRoute) ?? matchRoute,
      resolveRouteModule:
        (mod.resolveRouteModule as typeof resolveRouteModule) ?? resolveRouteModule,
      onRequest: mod.onRequest as MiddlewareFunction | undefined,
      preloadFonts: mod.preloadFonts as RegExp | undefined,
      actions: mod.actions as ServerEntryRuntime["actions"],
    };
  };

  // API routes handler (prod)
  routes.all("/api/*", async (c) => {
    try {
      const entry = await loadServerEntry();
      const apiRoutes = entry.apiRoutes;
      if (!apiRoutes || apiRoutes.length === 0) {
        return c.notFound();
      }

      const url = new URL(c.req.url);
      const safeOrigin = resolveRequestOrigin(c.req.raw, allowedHosts);
      const safeUrl = new URL(`${safeOrigin}${url.pathname}${url.search}`);
      const safeRequest = toSafeRequest(c.req.raw, safeUrl);

      const strippedPathname = stripBase(url.pathname, base);
      const match = entry.matchRoute(apiRoutes as unknown as RouteRecord[], strippedPathname);
      if (!match) return c.notFound();

      return await runMiddleware(
        [entry.onRequest, ...routeMiddleware(match?.route)],
        safeRequest,
        safeUrl,
        resolveRoutePathname(strippedPathname),
        match.params,
        async (locals) => {
          const method = c.req.method.toUpperCase();
          const apiRoute = match.route as unknown as ApiRouteEntry;
          const handler = apiRoute.methods[method];
          if (!handler) {
            return new Response("Method Not Allowed", {
              status: 405,
              headers: { Allow: Object.keys(apiRoute.methods).join(", ") },
            });
          }

          // La misma que vio el middleware: un cuerpo solo se puede leer una vez
          return handler({
            request: safeRequest,
            url: safeUrl,
            params: match.params,
            query: safeUrl.searchParams,
            locals,
          });
        },
      );
    } catch (error) {
      if (error instanceof RedirectResponse) {
        return c.redirect(error.location, error.status as 301 | 302 | 303 | 307 | 308);
      }
      console.error(pc.red("[API Route Error]"), error);
      return c.json({ error: "Internal server error" }, 500);
    }
  });

  // Endpoint de datos para client-side navigation
  routes.get("/__data", async (c) => {
    if (isInvalidDataRequest(c)) {
      return c.json({ error: "Cross-origin request blocked" }, 403);
    }

    const path = c.req.query("path");
    if (!path) {
      return c.json({ error: "Missing path parameter" }, 400);
    }
    if (!path.startsWith("/") || path.startsWith("//")) {
      return c.json({ error: "Invalid path parameter" }, 400);
    }

    try {
      const entry = await loadServerEntry();
      const strippedPathname = stripBase(path, base);
      const match = entry.matchRoute(entry.routes, strippedPathname);
      if (!match) {
        return c.json(null, 404);
      }

      const safeOrigin = resolveRequestOrigin(c.req.raw, allowedHosts);
      const originalUrl = new URL(c.req.url);
      const safeUrl = new URL(`${safeOrigin}${originalUrl.pathname}${originalUrl.search}`);
      const safeRequest = toSafeRequest(c.req.raw, safeUrl);

      // Ejecutar middleware y pipeline de datos
      return await runMiddleware(
        [entry.onRequest, ...routeMiddleware(match?.route)],
        safeRequest,
        safeUrl,
        resolveRoutePathname(strippedPathname),
        match.params,
        async (locals) => {
          // Dentro del pipeline: cargar el modulo de la pagina antes correria sus
          // efectos de nivel superior en una peticion que el guardia va a denegar
          const resolved = await entry.resolveRouteModule(match.route);
          // Una ruta csr no corre loaders: si aqui los corriera, la pagina
          // renderizaria distinto segun se llegue por navegacion o por URL directa.
          // El viaje a /__data de una ruta csr existe solo para correr el guardia
          if (resolved.csr) {
            return dataResponse(c, null);
          }
          const loaderUrl = new URL(path, safeOrigin);
          originalUrl.searchParams.forEach((value, key) => {
            if (key !== "path" && key !== "stableLayouts") {
              loaderUrl.searchParams.append(key, value);
            }
          });

          const loaderContext: LoaderContext = {
            request: c.req.raw,
            url: loaderUrl,
            params: match.params,
            query: loaderUrl.searchParams,
            locals,
          };

          // Layout loaders + page loader en paralelo
          const layoutInfos = resolved.layoutInfos as
            | Array<{ loader?: (ctx: LoaderContext) => Promise<unknown>; routeId: string }>
            | undefined;
          const hasLayoutLoaders = layoutInfos?.some((li) => li.loader);

          if (hasLayoutLoaders) {
            const stableParam = c.req.query("stableLayouts");
            const validIds = new Set(layoutInfos!.map((li) => li.routeId));
            const stableSet = stableParam
              ? new Set(stableParam.split(",").filter((id) => validIds.has(id)))
              : new Set<string>();

            // Un layout estable no sale en la respuesta. Mandarlo como `null`
            // lo haria indistinguible de un loader que corrio y devolvio `null`,
            // y el cliente rellenaria ese con datos de la ruta anterior
            const layoutPromises = layoutInfos!
              .filter((info) => info.loader && !stableSet.has(info.routeId))
              .map(async (info) => ({
                routeId: info.routeId,
                data: await info.loader!(loaderContext),
              }));

            const pagePromise = resolved.loader
              ? resolved.loader(loaderContext)
              : Promise.resolve(null);

            const [layoutResults, pageData] = await Promise.all([
              Promise.all(layoutPromises),
              pagePromise,
            ]);

            const layouts: Record<string, unknown> = {};
            for (const result of layoutResults) {
              layouts[result.routeId] = result.data;
            }

            return dataResponse(c, { page: pageData, layouts });
          }

          // Legacy: sin layout loaders
          if (!resolved.loader) {
            return dataResponse(c, null);
          }
          const data = await resolved.loader(loaderContext);
          return dataResponse(c, data);
        },
      );
    } catch (error) {
      if (error instanceof RedirectResponse) {
        return dataResponse(c, { __redirect: error.location, __status: error.status });
      }
      console.error(pc.red("[Data Endpoint Error]"), (error as Error).message);
      return c.json({ error: "Loader error" }, 500);
    }
  });

  routes.post("/__actions/:id", (c) =>
    handleAction(
      c,
      async (id) => {
        const actions = (await loadServerEntry()).actions;
        return actions && Object.hasOwn(actions, id) ? actions[id] : undefined;
      },
      async () => (await loadServerEntry()).onRequest,
      allowedHosts,
    ),
  );

  // Handler SSR: solo para rutas que no son assets
  routes.use("*", async (c) => {
    // Omitir si está solicitando un archivo de assets
    if (c.req.path.startsWith(`${prefix}/assets/`)) {
      return c.notFound();
    }
    if (isBlockedPageWrite(c)) {
      return c.text("Cross-origin request blocked", 403);
    }
    const url = new URL(c.req.url);

    try {
      // Ejecutar hook onRequest
      if (onRequest) {
        await onRequest(c);
      }

      // El HTML prerenderizado se sirve despues del hook del adaptador, que es
      // infraestructura y aplica a toda respuesta, y antes del middleware de la
      // app, que no corre para una pagina SSG: su HTML ya esta en disco
      const staticHtml = await readStaticHtml(url.pathname);
      if (staticHtml) {
        const status = url.pathname === "/404" ? 404 : 200;
        return c.html(staticHtml, status);
      }

      const entry = await loadServerEntry();
      const strippedPathname = stripBase(url.pathname, base);
      const match = entry.matchRoute(entry.routes, strippedPathname);

      // Ejecutar middleware de usuario con origin validado y pipeline SSR
      const safeOrigin = resolveRequestOrigin(c.req.raw, allowedHosts);
      const safeUrl = new URL(`${safeOrigin}${url.pathname}${url.search}`);
      const safeRequest = toSafeRequest(c.req.raw, safeUrl);

      return await runMiddleware(
        [entry.onRequest, ...routeMiddleware(match?.route ?? notFoundRouteOf(entry.routes))],
        safeRequest,
        safeUrl,
        resolveRoutePathname(strippedPathname),
        match?.params ?? {},
        async (locals) => {
          // Ejecutar hook onBeforeRender
          let renderContext: RenderOptions = {
            pathname: strippedPathname,
            request: safeRequest,
            routes: entry.routes,
            locals,
          };
          if (onBeforeRender) {
            renderContext = await onBeforeRender(renderContext);
          }

          // Renderizar página
          let result = await entry.renderPage(renderContext);

          // Ejecutar hook onAfterRender
          if (onAfterRender) {
            result = await onAfterRender(result);
          }

          if (result.redirectTo) {
            return c.redirect(result.redirectTo, result.status as 301 | 302 | 303 | 307 | 308);
          }

          // Detectar si la ruta es prerender
          const resolvedMatch = match ? await entry.resolveRouteModule(match.route) : null;
          const hydrate = resolvedMatch?.prerender !== true && shouldHydrate(result);
          const nonce = options.csp ? createNonce() : undefined;

          // Generar HTML completo (sin hidratación para rutas prerender)
          const { preloadScripts, preloadFonts, styles } = collectManifestAssets(
            result.errorPage ? errorRouteOf(entry.routes) : match?.route,
            entry.preloadFonts,
          );
          const prodInitialData = !hydrate
            ? undefined
            : result.layoutData
              ? { page: result.initialData ?? null, layouts: result.layoutData }
              : result.initialData;
          const html = generateHTML({
            html: rootHtml(result),
            head: result.head,
            initialData: prodInitialData,
            scripts: hydrate ? [entryClientScript()] : [],
            preloadScripts: hydrate ? preloadScripts : [],
            preloadFonts,
            styles,
            scriptPlacement: "head",
            includeInitialDataScript: hydrate,
            prehydrateScripts: result.prehydrateScripts,
            nonce,
            lang: result.lang,
          });

          if (nonce) {
            c.header("Content-Security-Policy", cspHeader(nonce, options.csp));
          }

          return c.html(html, result.status as 200 | 404 | 500);
        },
      );
    } catch (error) {
      if (error instanceof RedirectResponse) {
        return c.redirect(error.location, error.status as 301 | 302 | 303 | 307 | 308);
      }
      console.error(pc.red("[SSR Error]"), (error as Error).message);

      const errorHtml = generateHTML({
        html: '<div id="root"><h1>500 - Internal Server Error</h1></div>',
        head: "<title>Error</title>",
      });

      return c.html(errorHtml, 500);
    }
  });

  return app;
}

// Exportar tipos
export type { Context } from "hono";
export type { ViteDevServer } from "vite";
