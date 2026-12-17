import { HeadProvider, safeLang } from "@calumet/suamox-head";
import { stringify, unflatten } from "devalue";
import type React from "react";
import { createContext, createElement, useContext } from "react";

import { ClientValueProvider, createClientValueManager } from "./client-value.js";

export { useClientValue, ClientValueProvider, createClientValueManager } from "./client-value.js";
export type { ClientValuePatch, ClientValueManager } from "./client-value.js";

export interface LayoutInfo {
  component: React.ComponentType<{ children: React.ReactNode }>;
  loader?: (ctx: LoaderContext) => Promise<unknown>;
  routeId: string;
  hasLoader?: boolean;
}

export interface RouteRecord {
  path: string;
  filePath: string;
  component?: React.ComponentType<PageProps>;
  load?: RouteModuleLoader;
  layouts?: Array<React.ComponentType<{ children: React.ReactNode }>>;
  layoutInfos?: LayoutInfo[];
  getStaticPaths?: GetStaticPaths;
  prerender?: boolean;
  csr?: boolean;
  params: string[];
  isCatchAll: boolean;
  isIndex: boolean;
  priority: number;
  loader?: (ctx: LoaderContext) => Promise<unknown>;
  hasLoader?: boolean;
  hasLayoutLoaders?: boolean;
  layoutRouteIds?: string[];
  layoutFilePaths?: string[];
  /** Cadena de `middleware.ts` de la ruta, de la raiz de `pages/` hacia su carpeta */
  middleware?: MiddlewareHandler[];
  /** El router la mira para pedir `/__data` aunque la ruta no tenga loader */
  hasMiddleware?: boolean;
}

export interface LoaderContext {
  request: Request;
  url: URL;
  params: Record<string, string>;
  query: URLSearchParams;
  locals: Record<string, unknown>;
}

export interface MiddlewareContext {
  request: Request;
  url: URL;
  /** Ruta que caso, sin `base` y con el reroute aplicado. En `/__data` es la pagina, no `/__data`. */
  pathname: string;
  params: Record<string, string>;
  locals: Record<string, unknown>;
}

export type MiddlewareNext = () => Promise<Response>;
export type MiddlewareHandler = (
  context: MiddlewareContext,
  next: MiddlewareNext,
) => Response | Promise<Response>;

export interface ApiContext {
  request: Request;
  url: URL;
  params: Record<string, string>;
  query: URLSearchParams;
  locals: Record<string, unknown>;
}

export type ApiMethodHandler = (ctx: ApiContext) => Response | Promise<Response>;

export interface ApiRouteRecord {
  path: string;
  filePath: string;
  type: "api";
  methods: Record<string, ApiMethodHandler>;
  params: string[];
  isCatchAll: boolean;
  isIndex: boolean;
  priority: number;
}

/** Datos del loader. Acepta la funcion (`typeof loader`) o el tipo de los datos. */
export type LoaderData<L> = L extends (...args: never[]) => infer R
  ? Awaited<R> extends void
    ? undefined
    : Awaited<R>
  : L;

// oxlint-disable-next-line typescript/no-explicit-any -- el default del generico deja usar PageProps sin argumento de tipo
export interface PageProps<L = any> {
  data: LoaderData<L>;
}

export interface StaticPathEntry {
  params: Record<string, string>;
  props?: Record<string, unknown>;
}

export type GetStaticPaths = () => Promise<StaticPathEntry[]>;

export interface RouteModule {
  component: React.ComponentType<PageProps>;
  layouts?: Array<React.ComponentType<{ children: React.ReactNode }>>;
  layoutInfos?: LayoutInfo[];
  loader?: (ctx: LoaderContext) => Promise<unknown>;
  getStaticPaths?: GetStaticPaths;
  prerender?: boolean;
  csr?: boolean;
}

export type RouteModuleLoader = () => Promise<RouteModule>;

const LoaderDataContext = createContext<unknown>(null);
const StaticPropsContext = createContext<Record<string, unknown>>({});
const AllRouteDataContext = createContext<Record<string, unknown>>({});

// oxlint-disable-next-line typescript/no-explicit-any -- el default del generico deja llamar useLoaderData() sin argumento de tipo
export function useLoaderData<L = any>(): LoaderData<L> {
  return useContext(LoaderDataContext) as LoaderData<L>;
}

export function useRouteLoaderData<L = unknown>(routeId: string): LoaderData<L> | undefined {
  const allData = useContext(AllRouteDataContext);
  return allData[routeId] as LoaderData<L> | undefined;
}

export function useStaticProps<T = Record<string, unknown>>(): T {
  if (typeof window !== "undefined") {
    throw new Error("useStaticProps() is server-only. Use useLoaderData() on the client instead.");
  }
  return useContext(StaticPropsContext) as T;
}

export function stripBase(pathname: string, base: string): string {
  if (base === "/" || base === "") return pathname;
  if (pathname.startsWith(base)) {
    const stripped = pathname.slice(base.length);
    return stripped === "" ? "/" : stripped;
  }
  return pathname;
}

const REDIRECT_BRAND = Symbol.for("suamox.RedirectResponse");

export class RedirectResponse extends Error {
  readonly location: string;
  readonly status: number;

  constructor(location: string, status: number = 302) {
    super(`Redirect to ${location}`);
    this.name = "RedirectResponse";
    this.location = location;
    this.status = status;
    Object.defineProperty(this, REDIRECT_BRAND, { value: true });
  }

  // instanceof por marca: el adaptador y la app cargan copias distintas del modulo
  static [Symbol.hasInstance](value: unknown): boolean {
    return (
      typeof value === "object" &&
      value !== null &&
      REDIRECT_BRAND in value &&
      "location" in value &&
      typeof value.location === "string"
    );
  }
}

export function redirect(location: string, status: number = 302): never {
  throw new RedirectResponse(location, status);
}

/** Protocolos bloqueados para redirects (ref: CVE-2026-22029 en React Router) */
const UNSAFE_REDIRECT_PROTOCOLS = new Set([
  "javascript:",
  "data:",
  "blob:",
  "file:",
  "about:",
  "chrome:",
  "chrome-untrusted:",
  "content:",
  "devtools:",
  "filesystem:",
]);

const defaultRedirectBase = (): string =>
  typeof window !== "undefined" ? window.location.origin : "http://localhost";

/**
 * Comprueba solo el **protocolo**: bloquea `javascript:`, `data:` y compania.
 * Un destino en otro origen lo da por bueno, que es lo correcto para un
 * `redirect("https://checkout.stripe.com/...")` salido del codigo de la app.
 *
 * No alcanza para un destino que venga del usuario: para eso, `isSameOriginRedirect`.
 */
export function hasSafeRedirectProtocol(location: string, baseOrigin?: string): boolean {
  const base = baseOrigin ?? defaultRedirectBase();
  try {
    const url = new URL(location, base);
    return !UNSAFE_REDIRECT_PROTOCOLS.has(url.protocol);
  } catch {
    return false;
  }
}

/**
 * Comprueba que el destino resuelva dentro del propio origen. Es lo que hay que
 * usar cuando la URL viene del usuario —un `?returnTo=`, un campo de formulario—,
 * porque cierra el open redirect.
 *
 * Cubre las formas que no lo parecen: `//evil.com` y `/\evil.com` resuelven las dos
 * al origen `evil.com`, porque el parser de URL trata `\` como `/`. Un protocolo
 * peligroso tampoco pasa: su origen nunca coincide con el de la app.
 */
export function isSameOriginRedirect(location: string, baseOrigin?: string): boolean {
  const base = baseOrigin ?? defaultRedirectBase();
  try {
    return new URL(location, base).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

export interface MatchResult {
  route: RouteRecord;
  params: Record<string, string>;
  /**
   * Ruta contra la que se caso, ya normalizada y con el reroute aplicado.
   * Opcional porque el adaptador puede recibir un `matchRoute` de una version
   * anterior del runtime, que no lo devuelve.
   */
  pathname?: string;
}

export interface RenderOptions {
  pathname: string;
  request: Request;
  routes: RouteRecord[];
  props?: Record<string, unknown>;
  locals?: Record<string, unknown>;
}

export interface RenderResult {
  status: number;
  html: string;
  head?: string;
  /** `<html lang>` que pidio la pagina con `<Head lang>`, si lo pidio */
  lang?: string;
  initialData?: unknown;
  layoutData?: Record<string, unknown>;
  redirectTo?: string;
  /** Scripts inline de `useClientValue`, para inyectar al final del body */
  prehydrateScripts?: string[];
  /** Se pintó `500.tsx`: el cliente hidrata esa ruta y no la que casó con la URL */
  errorPage?: boolean;
}

export interface HydrationAdapter {
  hydrateRoot: typeof import("react-dom/client").hydrateRoot;
  createRoot: typeof import("react-dom/client").createRoot;
}

export type RerouteFn = (pathname: string) => string | void;

// En globalThis, como el contexto de head y el de client-value: el adaptador y
// la app pueden cargar copias distintas del modulo y las dos tienen que casar igual
const rerouteKey = Symbol.for("suamox.reroute");
const rerouteStore = globalThis as typeof globalThis & { [rerouteKey]?: RerouteFn | null };

/**
 * Registra el hook que traduce una URL a la ruta que debe casar.
 * Lo llama `virtual:pages` en cliente y servidor: si solo lo hiciera uno de los
 * dos, cada lado casaria una ruta distinta y la hidratacion no coincidiria.
 */
export function registerReroute(fn: RerouteFn | null): void {
  rerouteStore[rerouteKey] = fn ?? null;
  rerouteErrorReported = false;
}

let rerouteErrorReported = false;

/**
 * Deja el pathname con exactamente una barra inicial y sin la final.
 *
 * El parser de URL trata `\` como `/` en esquemas especiales, asi que tanto
 * `//evil.com` como `/\evil.com` resuelven al origen `evil.com` y no a una ruta.
 * Este valor acaba en `context.pathname`, que las guias tratan como de confianza.
 */
function normalizePathname(pathname: string): string {
  const withLeadingSlash = `/${pathname.replace(/^[/\\]+/, "")}`;
  return withLeadingSlash !== "/" && withLeadingSlash.endsWith("/")
    ? withLeadingSlash.slice(0, -1)
    : withLeadingSlash;
}

function applyReroute(pathname: string): string {
  const reroute = rerouteStore[rerouteKey];
  if (!reroute) {
    return pathname;
  }

  let rerouted: string | void;
  try {
    rerouted = reroute(pathname);
  } catch (error) {
    // Es codigo de la app y corre en cada match: que falle no puede tumbar la
    // peticion. Se avisa una vez porque si no, un hook roto inunda el log
    if (!rerouteErrorReported) {
      rerouteErrorReported = true;
      console.error("[suamox] reroute threw, using the requested pathname:", error);
    }
    return pathname;
  }

  return typeof rerouted === "string" ? normalizePathname(rerouted) : pathname;
}

/**
 * Decodifica un segmento suelto. Un `%` que no forma UTF-8 valido (el `%F1`
 * de latin-1, un `%zz`) no es un valor que una ruta pueda recibir: devuelve
 * `null` en vez de lanzar, para que quien casa decida que no hay ruta.
 */
const decodeSegment = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

/**
 * Parte el pathname y decodifica **cada segmento por separado**: decodificar
 * el path entero convertiria un `%2F` en una barra de mas y partiria un
 * parametro en dos. Devuelve `null` si algun segmento no se puede decodificar:
 * esa URL no casa con ninguna ruta, ni siquiera con un catch-all, porque el
 * parametro que extraeria no es texto valido.
 */
function decodePathSegments(pathname: string): string[] | null {
  const segments: string[] = [];
  for (const raw of (pathname === "" ? "/" : pathname).split("/")) {
    const decoded = decodeSegment(raw);
    if (decoded === null) {
      return null;
    }
    segments.push(decoded);
  }
  return segments;
}

/** El pathname decodificado y con el reroute aplicado, o `null` si no se puede decodificar */
function resolveDecodedPathname(pathname: string): { target: string; parts: string[] } | null {
  const segments = decodePathSegments(pathname);
  if (segments === null) {
    return null;
  }
  const parts = segments.filter(Boolean);
  const decoded = normalizePathname(`/${parts.join("/")}`);
  const target = applyReroute(decoded);
  // Solo si el reroute reescribio el path hay que volver a partirlo: partir el
  // que ya traemos desharia un `%2F` que vive dentro de un segmento
  return { target, parts: target === decoded ? parts : splitPath(target) };
}

/**
 * Traduce una URL a la ruta contra la que hay que casar: la decodifica, la
 * normaliza y le aplica el reroute. Es lo que el middleware tiene que ver, y el
 * adaptador la llama directamente para no depender de que `matchRoute` case.
 *
 * Una URL que no se puede decodificar se devuelve tal cual vino: no casa con
 * ninguna ruta, pero el middleware del 404 sigue viendo la ruta que se pidio.
 */
export function resolveRoutePathname(pathname: string): string {
  const resolved = resolveDecodedPathname(pathname);
  return resolved ? resolved.target : normalizePathname(pathname === "" ? "/" : pathname);
}

const splitPath = (value: string): string[] => value.split("/").filter(Boolean);

type CompiledRoute =
  | { kind: "static"; path: string }
  | { kind: "dynamic"; parts: readonly string[] }
  | { kind: "catchAll"; baseParts: readonly string[]; paramName: string };

/**
 * El patron de una ruta no cambia nunca, pero `matchRoute` recorre la tabla entera
 * en cada peticion, en cada navegacion y en cada hover sobre un enlace. En WeakMap
 * para que un rebuild del module graph no deje entradas colgadas.
 */
const compiledRoutes = new WeakMap<RouteRecord, CompiledRoute>();

function compileRoute(route: RouteRecord): CompiledRoute {
  const cached = compiledRoutes.get(route);
  if (cached) {
    return cached;
  }

  const pattern = route.path;
  let compiled: CompiledRoute;

  if (!pattern.includes(":") && !pattern.includes("*")) {
    compiled = { kind: "static", path: pattern };
  } else if (pattern.endsWith("/*")) {
    compiled = {
      kind: "catchAll",
      baseParts: splitPath(pattern.slice(0, -2)),
      paramName: route.params[route.params.length - 1] ?? "all",
    };
  } else {
    compiled = { kind: "dynamic", parts: splitPath(pattern) };
  }

  compiledRoutes.set(route, compiled);
  return compiled;
}

/**
 * Hace match de un pathname contra rutas y extrae params
 */
export function matchRoute(routes: RouteRecord[], pathname: string): MatchResult | null {
  const resolved = resolveDecodedPathname(pathname);
  // Una URL con un segmento que no se puede decodificar no casa con ninguna
  // ruta: respondera el 404 sin correr loaders ni pasar por el manejo de errores
  if (resolved === null) {
    return null;
  }
  const { target, parts: targetParts } = resolved;

  for (const route of routes) {
    const match = matchPattern(compileRoute(route), target, targetParts);
    if (match) {
      return {
        route,
        params: match.params,
        pathname: target,
      };
    }
  }

  return null;
}

/**
 * Hace match de un patrón ya compilado contra un pathname y sus segmentos.
 * Recibe los segmentos partidos porque `matchRoute` los reusa para toda la tabla.
 */
function matchPattern(
  compiled: CompiledRoute,
  pathname: string,
  pathParts: readonly string[],
): { params: Record<string, string> } | null {
  if (compiled.kind === "static") {
    return compiled.path === pathname ? { params: {} } : null;
  }

  if (compiled.kind === "catchAll") {
    const { baseParts, paramName } = compiled;
    const params: Record<string, string> = {};

    // Verificar si coincide la base y extraer params dinámicos
    for (let i = 0; i < baseParts.length; i++) {
      const patternPart = baseParts[i];
      const pathPart = pathParts[i];

      if (!patternPart || !pathPart) {
        return null;
      }

      if (patternPart.startsWith(":")) {
        params[patternPart.slice(1)] = pathPart;
        continue;
      }

      if (patternPart !== pathPart) {
        return null;
      }
    }

    params[paramName] = pathParts.slice(baseParts.length).join("/");
    return { params };
  }

  const { parts } = compiled;
  if (parts.length !== pathParts.length) {
    return null;
  }

  const params: Record<string, string> = {};

  for (let i = 0; i < parts.length; i++) {
    const patternPart = parts[i]!;
    const pathPart = pathParts[i]!;

    if (patternPart.startsWith(":")) {
      // Parámetro dinámico
      params[patternPart.slice(1)] = pathPart;
    } else if (patternPart !== pathPart) {
      // La parte estática no coincide
      return null;
    }
  }

  return { params };
}

export function createPageElement(
  route: RouteRecord,
  data: unknown,
  staticProps?: Record<string, unknown>,
  layoutData?: Record<string, unknown>,
): React.ReactElement {
  if (!route.component) {
    throw new Error(`Route component not resolved for ${route.path}`);
  }
  const pageElement = createElement(route.component, { data });
  const layoutInfos = route.layoutInfos;

  let tree: React.ReactElement;

  if (layoutInfos && layoutInfos.length > 0 && layoutData) {
    // Cada layout tiene su propio LoaderDataContext.Provider
    tree = layoutInfos.reduceRight<React.ReactElement>(
      (child, info) => {
        const layoutElement = createElement(info.component, null, child);
        const thisData = layoutData[info.routeId];
        if (thisData !== undefined) {
          return createElement(LoaderDataContext.Provider, { value: thisData }, layoutElement);
        }
        return layoutElement;
      },
      // La pagina queda envuelta con su propio provider
      createElement(LoaderDataContext.Provider, { value: data }, pageElement),
    );
  } else {
    // Legacy: un solo provider para todo
    const layouts = route.layouts ?? [];
    const withLayouts =
      layouts.length === 0
        ? pageElement
        : layouts.reduceRight<React.ReactElement>(
            (child, Layout) => createElement(Layout, null, child),
            pageElement,
          );
    tree = createElement(LoaderDataContext.Provider, { value: data }, withLayouts);
  }

  // Construir mapa completo de route data para useRouteLoaderData
  const allRouteData: Record<string, unknown> = {};
  if (layoutData) {
    Object.assign(allRouteData, layoutData);
  }
  if (data !== null && data !== undefined) {
    allRouteData[route.path] = data;
  }
  tree = createElement(AllRouteDataContext.Provider, { value: allRouteData }, tree);

  if (staticProps) {
    return createElement(StaticPropsContext.Provider, { value: staticProps }, tree);
  }

  return tree;
}

export async function resolveRouteModule(route: RouteRecord): Promise<RouteRecord> {
  if (route.component) {
    return route;
  }

  if (!route.load) {
    return route;
  }

  const loaded = await route.load();
  route.component = loaded.component;
  route.layouts = loaded.layouts ?? [];
  route.layoutInfos = loaded.layoutInfos;
  route.loader = loaded.loader;
  route.getStaticPaths = loaded.getStaticPaths;
  route.prerender = loaded.prerender === true;
  route.csr = loaded.csr === true;

  return route;
}

export async function hydrateApp(
  routes: RouteRecord[],
  adapter?: HydrationAdapter,
  base: string = "/",
): Promise<void> {
  const rootElement = document.getElementById("root");
  if (!rootElement) {
    return;
  }

  const match = matchRoute(routes, stripBase(window.location.pathname, base));
  if (!match) {
    return;
  }

  const payload = (window as Window & { __INITIAL_DATA__?: unknown }).__INITIAL_DATA__;
  const rawInitialData = payload === undefined ? null : (deserializeData(payload) ?? null);
  const resolvedRoute = await resolveRouteModule(match.route);

  let initialData: unknown = null;
  let layoutData: Record<string, unknown> | undefined;

  if (
    rawInitialData &&
    typeof rawInitialData === "object" &&
    "page" in (rawInitialData as Record<string, unknown>)
  ) {
    const structured = rawInitialData as { page: unknown; layouts: Record<string, unknown> };
    initialData = structured.page;
    layoutData = structured.layouts;
  } else {
    initialData = rawInitialData;
  }

  const pageElement = createPageElement(resolvedRoute, initialData, undefined, layoutData);
  // El Provider tiene que estar tambien en el cliente: useId numera segun la posicion
  // en el arbol, y si el servidor tiene un nivel de mas las claves no coinciden
  const element = createElement(
    HeadProvider,
    null,
    createElement(ClientValueProvider, { value: createClientValueManager("client") }, pageElement),
  );

  let hydrateRoot = adapter?.hydrateRoot;
  let createRoot = adapter?.createRoot;
  if (!hydrateRoot || !createRoot) {
    const client = await import("react-dom/client");
    hydrateRoot = client.hydrateRoot;
    createRoot = client.createRoot;
  }

  if (resolvedRoute.csr) {
    createRoot(rootElement).render(element);
    return;
  }

  hydrateRoot(rootElement, element);
}

// devalue serializa el ArrayBuffer de respaldo entero, no solo la vista, y en Node el pool de
// Buffer se comparte entre peticiones: un Buffer de 2 bytes arrastraria 64 KB de memoria ajena
const rejectBinary = {
  binary: (value: unknown): false => {
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
      throw new TypeError(
        "Un loader no puede devolver datos binarios (Buffer, TypedArray, ArrayBuffer): se " +
          "serializaria el ArrayBuffer completo, que en Node comparte memoria con otras " +
          "peticiones. Conviertelo a texto (base64) o sirvelo desde su propia ruta.",
      );
    }
    return false;
  },
};

/** Serializa datos de forma segura para inyección en HTML. Formato devalue, no JSON plano. */
export function serializeData(data: unknown): string {
  const serialized = stringify(data, rejectBinary);
  // El payload va dentro de un <script>. devalue interpola en crudo los flags de un RegExp y
  // el toISOString() de un Date, que un Symbol.toStringTag mentiroso puede convertir en codigo
  JSON.parse(serialized);
  // Escapar entidades HTML para prevenir XSS
  // Solo se escapan <, > y & que pueden romper el contexto del script
  return serialized.replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

/** Inverso de `serializeData`, sobre el valor ya parseado como JSON. */
export function deserializeData(payload: unknown): unknown {
  // Un payload que no escribimos nosotros se trata como sin datos: que la app arranque
  if (typeof payload !== "number" && !Array.isArray(payload)) return null;
  try {
    return unflatten(payload);
  } catch (error) {
    console.warn("[suamox] payload de datos ilegible, se ignora:", error);
    return null;
  }
}

/**
 * Genera la plantilla HTML con datos iniciales
 */
export function generateHTML(options: {
  html: string;
  head?: string;
  initialData?: unknown;
  scripts?: string[];
  preloadScripts?: string[];
  preloadFonts?: string[];
  styles?: string[];
  includeInitialDataScript?: boolean;
  scriptPlacement?: "head" | "body";
  prehydrateScripts?: string[];
  /** Nonce para los scripts inline, si la app sirve una CSP estricta por cabecera */
  nonce?: string;
  /**
   * Emite un `<meta http-equiv="content-security-policy">` con el hash de cada script
   * inline. Funciona igual en SSR que en SSG, donde un nonce por peticion no existe.
   * Recibe el hasher porque este modulo tambien se carga en el navegador y no puede
   * importar `node:crypto`.
   */
  csp?: { hash: (code: string) => string; directives?: string };
  /**
   * Valor de `<html lang>`, `"en"` por defecto. Pasa por `safeLang`, que
   * descarta lo que no sea una etiqueta de idioma.
   */
  lang?: string;
}): string {
  const {
    html,
    head = "",
    initialData,
    scripts = [],
    preloadScripts = [],
    preloadFonts = [],
    styles = [],
    includeInitialDataScript = true,
    scriptPlacement = "body",
    prehydrateScripts = [],
    nonce,
    csp,
    lang,
  } = options;

  const escapeAttr = (value: string): string =>
    value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

  const uniqueStyles = Array.from(new Set(styles));
  const uniquePreloadScripts = Array.from(new Set(preloadScripts));
  const uniqueScripts = Array.from(new Set(scripts));

  // `crossorigin` siempre: una fuente se pide en modo CORS, y sin el atributo el
  // navegador descarta la precarga y la vuelve a pedir
  const fontTags = Array.from(new Set(preloadFonts))
    .map((href) => `<link rel="preload" as="font" href="${escapeAttr(href)}" crossorigin>`)
    .join("\n    ");

  const styleTags = uniqueStyles
    .map((href) => `<link rel="stylesheet" href="${escapeAttr(href)}">`)
    .join("\n    ");

  const preloadTags = uniquePreloadScripts
    .map((href) => `<link rel="modulepreload" href="${escapeAttr(href)}">`)
    .join("\n    ");

  const scriptTags = uniqueScripts
    .map((src) => `<script type="module" src="${escapeAttr(src)}"></script>`)
    .join("\n    ");

  const nonceAttr = nonce ? ` nonce="${escapeAttr(nonce)}"` : "";

  const dataScriptBody = includeInitialDataScript
    ? `\n      window.__INITIAL_DATA__ = ${serializeData(initialData ?? null)};\n    `
    : null;

  const dataScript =
    dataScriptBody === null ? "" : `<script${nonceAttr}>${dataScriptBody}</script>`;

  // Van antes de los scripts de modulo: tienen que correr antes de que React hidrate
  const prehydrateTags = prehydrateScripts
    .map((code) => `<script${nonceAttr}>${code}</script>`)
    .join("\n    ");

  // El hash CSP se calcula sobre el contenido exacto entre las etiquetas
  const inlineBodies = [...(dataScriptBody === null ? [] : [dataScriptBody]), ...prehydrateScripts];
  const cspMeta = csp
    ? `<meta http-equiv="content-security-policy" content="${escapeAttr(
        [
          `script-src 'self' ${inlineBodies.map((body) => `'${csp.hash(body)}'`).join(" ")}`.trim(),
          csp.directives,
        ]
          .filter(Boolean)
          .join("; "),
      )}">`
    : "";

  const headContent = [
    cspMeta,
    head,
    fontTags,
    styleTags,
    preloadTags,
    scriptPlacement === "head" ? scriptTags : "",
  ]
    .filter(Boolean)
    .join("\n    ");
  const bodyScripts = scriptPlacement === "body" ? scriptTags : "";
  const bodyContent = [html, prehydrateTags, dataScript, bodyScripts]
    .filter(Boolean)
    .join("\n    ");

  return `<!DOCTYPE html>
<html lang="${escapeAttr(safeLang(lang))}">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    ${headContent}
  </head>
  <body>
    ${bodyContent}
  </body>
</html>`;
}
