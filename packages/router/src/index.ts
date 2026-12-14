import {
  ClientValueProvider,
  createClientValueManager,
  createPageElement,
  deserializeData,
  hasSafeRedirectProtocol,
  matchRoute,
  resolveRouteModule,
  stripBase,
  type HydrationAdapter,
  type RouteRecord,
} from "@calumet/suamox";
import { HeadProvider } from "@calumet/suamox-head";
import { createElement, useEffect, useRef, useState } from "react";
import type { Root } from "react-dom/client";

export interface RouterOptions {
  routes: RouteRecord[];
  adapter?: HydrationAdapter;
  rootElementId?: string;
  baseUrl?: string;
  base?: string;
  prefetch?: boolean;
}

export interface NavigateOptions {
  replace?: boolean;
  scroll?: boolean;
}

export interface RouterInstance {
  navigate: (to: string, options?: NavigateOptions) => Promise<void>;
  /** Reejecuta los loaders de la ruta activa y sus layouts. */
  revalidate: () => Promise<void>;
  dispose: () => void;
}

type ResolvedMatch = { route: RouteRecord; params: Record<string, string> };

const MAX_REDIRECTS = 5;

/**
 * Los parametros que salen de la ruta del propio layout. El `routeId` es su
 * directorio bajo `pages/` —`layout:[lang]`, `layout:root`—, asi que los
 * segmentos dinamicos que lleva encima se leen de ahi.
 */
const layoutParamNames = (routeId: string): string[] => {
  // El layout raiz no lleva prefijo: su id es `root` a secas
  if (!routeId.startsWith("layout:")) {
    return [];
  }
  const names: string[] = [];
  for (const segment of routeId.slice("layout:".length).split("/")) {
    // `[lang]`, `[...slug]` y `[[lang]]` por igual
    const name = /^\[{1,2}(?:\.{3})?([^\]]+)\]{1,2}$/.exec(segment)?.[1];
    if (name) {
      names.push(name);
    }
  }
  return names;
};

const canUseDOM = (): boolean => typeof window !== "undefined" && typeof document !== "undefined";

const isModifiedEvent = (event: MouseEvent): boolean =>
  event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

const shouldIgnoreAnchor = (anchor: HTMLAnchorElement): boolean => {
  const rel = anchor.getAttribute("rel");
  return (
    anchor.hasAttribute("download") ||
    (anchor.target && anchor.target !== "_self") ||
    anchor.getAttribute("data-suamox-router") === "false" ||
    (rel ? rel.split(" ").includes("external") : false)
  );
};

const isSameDocumentHash = (url: URL): boolean => {
  if (!url.hash) {
    return false;
  }
  return url.pathname === window.location.pathname && url.search === window.location.search;
};

const resolveMatch = (routes: RouteRecord[], pathname: string): ResolvedMatch | null => {
  const match = matchRoute(routes, pathname);
  if (match) {
    return match;
  }
  const notFoundRoute = routes.find((route) => route.path === "/404");
  if (!notFoundRoute) {
    return null;
  }
  return { route: notFoundRoute, params: {} };
};

const scrollToLocation = (hash: string): void => {
  if (!hash) {
    window.scrollTo(0, 0);
    return;
  }
  const id = hash.slice(1);
  if (!id) {
    return;
  }
  const target = document.getElementById(id);
  if (target instanceof HTMLElement) {
    target.scrollIntoView();
  }
};

const asRecord = (value: unknown): Record<string, unknown> =>
  (value ?? {}) as Record<string, unknown>;

const normalizeAdapterLike = (value: unknown): HydrationAdapter | null => {
  const source = asRecord(value);
  const sourceDefault = asRecord(source.default);

  const hydrateRoot =
    (source.hydrateRoot as HydrationAdapter["hydrateRoot"] | undefined) ??
    (sourceDefault.hydrateRoot as HydrationAdapter["hydrateRoot"] | undefined);
  const createRoot =
    (source.createRoot as HydrationAdapter["createRoot"] | undefined) ??
    (sourceDefault.createRoot as HydrationAdapter["createRoot"] | undefined);

  if (typeof hydrateRoot !== "function" || typeof createRoot !== "function") {
    return null;
  }

  return { hydrateRoot, createRoot };
};

const ensureAdapter = async (adapter?: HydrationAdapter): Promise<HydrationAdapter> => {
  const normalizedAdapter = normalizeAdapterLike(adapter);
  if (normalizedAdapter) {
    return normalizedAdapter;
  }

  const client = await import("react-dom/client");
  const normalizedClientAdapter = normalizeAdapterLike(client);
  if (normalizedClientAdapter) {
    return normalizedClientAdapter;
  }

  throw new TypeError(
    "[suamox-router] Could not resolve react-dom/client hydration APIs (hydrateRoot/createRoot).",
  );
};

let activeRouter: RouterInstance | null = null;
let pendingRevalidation = false;

/** Reejecuta los loaders de la ruta activa y sus layouts, sin tener que guardar la instancia. */
export function revalidate(): Promise<void> {
  if (activeRouter) {
    return activeRouter.revalidate();
  }
  // Sin router todavia (hidratacion en curso): se corre al registrarse, no se descarta
  pendingRevalidation = true;
  return Promise.resolve();
}

export interface BlockerNavigation {
  from: URL;
  to: URL;
}

export type BlockerFunction = (navigation: BlockerNavigation) => boolean;

export interface Blocker {
  state: "unblocked" | "blocked";
  /** El destino retenido mientras `state` es `"blocked"`. */
  to: URL | null;
  /** Sigue al destino sin volver a preguntar. */
  proceed: () => void;
  /** Se queda en la pantalla actual. */
  reset: () => void;
}

interface BlockerEntry {
  shouldBlock: BlockerFunction;
  block: (to: URL, proceed: () => void) => void;
}

// Del modulo y no del router: quien usa el hook no tiene la instancia de `startRouter()`
const blockers = new Set<BlockerEntry>();

const noop = (): void => {};

/**
 * Retiene la navegación interna (enlaces, `navigate()`, atrás y adelante) mientras
 * `shouldBlock` diga que sí. Recargar o cerrar la pestaña es cosa de `beforeunload`.
 */
export function useBlocker(shouldBlock: boolean | BlockerFunction): Blocker {
  const [pending, setPending] = useState<{ to: URL; proceed: () => void } | null>(null);
  const latest = useRef(shouldBlock);

  useEffect(() => {
    latest.current = shouldBlock;
  });

  useEffect(() => {
    const entry: BlockerEntry = {
      shouldBlock: (navigation) => {
        const current = latest.current;
        return typeof current === "function" ? current(navigation) : current;
      },
      block: (to, proceed) => setPending({ to, proceed }),
    };
    blockers.add(entry);
    return () => {
      blockers.delete(entry);
    };
  }, []);

  if (!pending) {
    return { state: "unblocked", to: null, proceed: noop, reset: noop };
  }
  return {
    state: "blocked",
    to: pending.to,
    proceed: () => {
      setPending(null);
      pending.proceed();
    },
    reset: () => setPending(null),
  };
}

/** El primer bloqueador registrado que retiene esta navegación. */
const findBlocker = (from: URL, to: URL): BlockerEntry | undefined => {
  // Misma pagina: no se sale de ella, solo cambia el ancla
  if (from.pathname === to.pathname && from.search === to.search) {
    return undefined;
  }
  for (const entry of blockers) {
    if (entry.shouldBlock({ from, to })) {
      return entry;
    }
  }
  return undefined;
};

/** Cada entrada que crea el router lleva su posicion, para deshacer un atras bloqueado. */
const HISTORY_INDEX = "suamoxIndex";

/**
 * La posicion real de la entrada, con la Navigation API. Sin ella vale `suamoxIndex`, que
 * no ve las entradas que el router no creo ni las anclas que no paso por su `popstate`.
 */
const navigationIndex = (): number | null => {
  const { navigation } = window as { navigation?: { currentEntry: { index: number } | null } };
  const index = navigation?.currentEntry?.index;
  return typeof index === "number" && index >= 0 ? index : null;
};

const readHistoryIndex = (state: unknown): number | null => {
  const value = (state as Record<string, unknown> | null)?.[HISTORY_INDEX];
  return typeof value === "number" ? value : null;
};

/** Respuesta de una acción con estado de fallo. `data` es el cuerpo ya leído. */
export class ActionError extends Error {
  readonly status: number;
  readonly data: unknown;

  constructor(status: number, data: unknown) {
    super(`[suamox-router] Action failed with status ${status}`);
    this.name = "ActionError";
    this.status = status;
    this.data = data;
  }
}

/**
 * Las pone solo el adaptador, que quita las que traiga el `Response` de una acción: marcan
 * la respuesta que serializó él y la redirección que no se siguió
 */
const ACTION_DATA_HEADER = "x-suamox-action";
const ACTION_REDIRECT_HEADER = "x-suamox-redirect";
const ACTION_REDIRECT_STATUS_HEADER = "x-suamox-redirect-status";

const readActionBody = async (response: Response): Promise<unknown> => {
  if (response.headers.get(ACTION_DATA_HEADER)) {
    return deserializeData(await response.json());
  }
  const text = await response.text();
  if (!text) {
    return undefined;
  }
  return response.headers.get("content-type")?.includes("application/json")
    ? (JSON.parse(text) as unknown)
    : text;
};

/**
 * Uso interno del plugin: reemplaza cada export de un `*.actions.ts` en el bundle del
 * navegador. Un único `FormData` viaja tal cual; cualquier otra lista de argumentos, en JSON.
 */
export function createAction(id: string, base = "/"): (...args: unknown[]) => Promise<unknown> {
  return async (...args) => {
    const [first] = args;
    const isForm = args.length === 1 && first instanceof FormData;
    const response = await fetch(`${base === "/" ? "" : base}/__actions/${id}`, {
      method: "POST",
      headers: isForm ? undefined : { "Content-Type": "application/json" },
      body: isForm ? first : JSON.stringify(args),
      // El adaptador manda la redirección como dato; una de 3xx real es de otra capa
      redirect: "manual",
    });
    if (response.type === "opaqueredirect") {
      throw new ActionError(0, null);
    }
    // No se puede asumir que la escritura no ocurrió: la acción pudo escribir y redirigir.
    // Quien llama decide si navega a `redirect`
    const redirect = response.headers.get(ACTION_REDIRECT_HEADER);
    if (redirect) {
      const status = Number(response.headers.get(ACTION_REDIRECT_STATUS_HEADER)) || 302;
      throw new ActionError(status, { redirect });
    }
    const data = await readActionBody(response);
    if (!response.ok) {
      throw new ActionError(response.status, data);
    }
    return data;
  };
}

export async function startRouter(options: RouterOptions): Promise<RouterInstance> {
  const { routes, adapter, rootElementId = "root", baseUrl, base = "/", prefetch = true } = options;

  if (!canUseDOM()) {
    return {
      navigate: async () => {},
      revalidate: async () => {},
      dispose: () => {},
    };
  }

  const rootElement = document.getElementById(rootElementId);
  if (!rootElement) {
    return {
      navigate: async () => {},
      revalidate: async () => {},
      dispose: () => {},
    };
  }

  const adapterPromise = ensureAdapter(adapter);
  const origin = baseUrl ?? window.location.origin;
  let root: Root | null = null;
  let navigationId = 0;
  const initialPayload = (window as Window & { __INITIAL_DATA__?: unknown }).__INITIAL_DATA__;
  let initialData: unknown =
    initialPayload === undefined ? undefined : deserializeData(initialPayload);
  const prefetched = new Map<string, Promise<void>>();

  // Track current layout chain and cached layout data
  let currentLayoutRouteIds: string[] = [];
  let currentLayoutData: Record<string, unknown> = {};
  // Los params con los que se cargaron esos datos: el routeId solo no distingue
  // `/es/correos` de `/en/correos`, que comparten layout
  let currentParams: Record<string, string> = {};
  let currentSearch = "";

  // Una recarga conserva el `history.state`, y con el la posicion de la entrada
  const initialState: unknown = window.history.state;
  let historyIndex = navigationIndex() ?? readHistoryIndex(initialState) ?? 0;
  if (readHistoryIndex(initialState) === null) {
    const previous = initialState && typeof initialState === "object" ? initialState : {};
    window.history.replaceState({ ...previous, [HISTORY_INDEX]: historyIndex }, "");
  }
  // La URL que se ve: al llegar `popstate` `location` ya muestra el destino
  let currentHref = window.location.href;
  // El `history.go()` con que se deshace un atras bloqueado, a que posicion vuelve
  let restoringTo: number | null = null;
  let afterRestore: (() => void) | null = null;
  // La posicion a la que lleva `proceed()`: ese `popstate` ya esta aceptado
  let proceedingTo: number | null = null;

  const isClientNavigable = (target: URL): boolean => {
    if (target.origin !== window.location.origin) {
      return false;
    }
    const apiPrefix = base === "/" ? "/api" : `${base}/api`;
    if (target.pathname.startsWith(`${apiPrefix}/`) || target.pathname === apiPrefix) {
      return false;
    }
    // Sin `/404` de por medio: una URL sin ruta propia puede ser de otro backend en el
    // mismo origen, y si no lo es el servidor pinta el 404 con su status
    const match = matchRoute(routes, stripBase(target.pathname, base));
    return !!match && !match.route.prerender;
  };

  const renderLocation = async (
    url: URL,
    {
      scroll = true,
      useInitialData = false,
      revalidate = false,
      redirects = 0,
    }: {
      scroll?: boolean;
      useInitialData?: boolean;
      revalidate?: boolean;
      redirects?: number;
    },
  ): Promise<void> => {
    const activeId = ++navigationId;
    // El servidor pintó `500.tsx` en lugar de la ruta de la URL
    const errorRoute =
      useInitialData && rootElement.hasAttribute("data-suamox-error")
        ? routes.find((route) => route.path === "/500")
        : undefined;
    const match = errorRoute
      ? { route: errorRoute, params: {} }
      : resolveMatch(routes, stripBase(url.pathname, base));

    if (!match) {
      return;
    }

    const resolvedRoute = await resolveRouteModule(match.route);
    let data: unknown = null;
    let layoutData: Record<string, unknown> | undefined;
    let redirectTo: URL | null = null;
    // El cache de layouts no se toca hasta pasado el corte por navegacion superada
    let nextLayoutData: Record<string, unknown> | null = null;

    // `hasMiddleware` entra en la condicion de csr tambien: una ruta csr se salta
    // el viaje al servidor, y con el se saltaria su guardia al navegar
    if (!resolvedRoute.csr || match.route.hasMiddleware) {
      if (useInitialData && initialData !== undefined) {
        // Parse structured initial data
        const raw = initialData;
        if (raw && typeof raw === "object" && "page" in (raw as Record<string, unknown>)) {
          const structured = raw as { page: unknown; layouts: Record<string, unknown> };
          data = structured.page;
          layoutData = structured.layouts;
          currentLayoutData = { ...structured.layouts };
        } else {
          data = raw;
        }
        initialData = undefined;
        // `hasMiddleware` entra aqui a proposito: sin esto un guardia de una pagina
        // sin loader no correria al navegar dentro de la SPA, y correr a veces es peor
      } else if (
        resolvedRoute.loader ||
        match.route.hasLoader ||
        match.route.hasLayoutLoaders ||
        match.route.hasMiddleware
      ) {
        try {
          // Determine stable layouts
          const newLayoutRouteIds: string[] =
            (match.route as ResolvedMatch["route"] & { layoutRouteIds?: string[] })
              .layoutRouteIds ?? [];
          // Los que declaran `export const revalidate = true`: su loader depende
          // de algo que desde el navegador no se puede comparar, como `locals`
          const alwaysRevalidate = new Set(
            (match.route as ResolvedMatch["route"] & { alwaysRevalidateLayouts?: string[] })
              .alwaysRevalidateLayouts ?? [],
          );
          const stableLayouts: string[] = [];
          // Un loader de layout recibe la query entera, y nada declara cual la lee
          const sameSearch = currentSearch === url.search;
          if (!revalidate && sameSearch) {
            for (const id of newLayoutRouteIds) {
              if (
                alwaysRevalidate.has(id) ||
                !currentLayoutRouteIds.includes(id) ||
                !(id in currentLayoutData)
              ) {
                continue;
              }
              // Un layout bajo un segmento dinamico comparte routeId entre
              // todos los valores del parametro, asi que el id solo no dice si
              // sus datos siguen valiendo
              const sameParams = layoutParamNames(id).every(
                (name) => currentParams[name] === match.params[name],
              );
              if (sameParams) {
                stableLayouts.push(id);
              }
            }
          }

          const dataUrl = new URL(`${base === "/" ? "" : base}/__data`, origin);
          dataUrl.searchParams.set("path", url.pathname);
          url.searchParams.forEach((value, key) => {
            dataUrl.searchParams.append(key, value);
          });
          if (stableLayouts.length > 0) {
            dataUrl.searchParams.set("stableLayouts", stableLayouts.join(","));
          }

          const response = await fetch(dataUrl.toString());
          if (!response.ok) {
            throw new Error(`Data fetch failed: ${response.status}`);
          }
          const json: unknown = deserializeData(await response.json());
          if (
            json != null &&
            typeof json === "object" &&
            "__redirect" in (json as Record<string, unknown>)
          ) {
            redirectTo = new URL((json as { __redirect: string }).__redirect, origin);
          } else if (
            json != null &&
            typeof json === "object" &&
            "page" in (json as Record<string, unknown>)
          ) {
            const structured = json as { page: unknown; layouts: Record<string, unknown> };
            data = structured.page;
            // Lo que viene es lo que corrio, `null` incluido. Lo que falta son
            // los que se declararon estables, y esos salen del cache
            layoutData = { ...structured.layouts };
            for (const id of stableLayouts) {
              if (!(id in layoutData)) {
                layoutData[id] = currentLayoutData[id];
              }
            }
            nextLayoutData = { ...layoutData };
          } else {
            data = json;
            nextLayoutData = {};
          }
        } catch (err) {
          if (activeId !== navigationId) {
            return;
          }
          // La URL ya cambio: sin sus datos la pantalla no puede quedarse en la anterior, y
          // que la pinte el servidor. `revalidate` no cambia la URL y rechaza
          if (!revalidate && !useInitialData) {
            window.location.reload();
            return;
          }
          throw err;
        }
      }
    }

    if (activeId !== navigationId) {
      return;
    }

    if (redirectTo) {
      if (!hasSafeRedirectProtocol(redirectTo.href)) {
        throw new Error(`[suamox-router] Blocked redirect to unsafe URL: ${redirectTo.href}`);
      }
      if (isClientNavigable(redirectTo)) {
        if (redirects >= MAX_REDIRECTS) {
          throw new Error(`[suamox-router] Too many redirects: ${redirectTo.pathname}`);
        }
        const nextUrl = `${redirectTo.pathname}${redirectTo.search}${redirectTo.hash}`;
        window.history.replaceState({ [HISTORY_INDEX]: historyIndex }, "", nextUrl);
        currentHref = window.location.href;
        return renderLocation(redirectTo, { scroll, redirects: redirects + 1 });
      }
      window.location.assign(redirectTo.toString());
      return;
    }

    // Update current layout chain. Los tres van juntos: unos datos guardados
    // sin sus params dejan al guardia de arriba comparando pares descuadrados
    if (nextLayoutData) {
      currentLayoutData = nextLayoutData;
    }
    currentLayoutRouteIds =
      (match.route as ResolvedMatch["route"] & { layoutRouteIds?: string[] }).layoutRouteIds ?? [];
    currentParams = match.params;
    currentSearch = url.search;

    // El arbol tiene que tener los mismos niveles que en SSR: useId numera por
    // posicion, y un Provider de menos desalinea las claves de useClientValue
    const element = createElement(
      HeadProvider,
      null,
      createElement(
        ClientValueProvider,
        { value: createClientValueManager("client") },
        createPageElement(resolvedRoute, data, undefined, layoutData),
      ),
    );

    if (!root) {
      const resolvedAdapter = await adapterPromise;
      if (resolvedRoute.csr) {
        root = resolvedAdapter.createRoot(rootElement);
        root.render(element);
      } else {
        root = resolvedAdapter.hydrateRoot(rootElement, element);
      }
    } else {
      root.render(element);
    }

    if (scroll) {
      scrollToLocation(url.hash);
    }
  };

  const navigateTo = async (
    to: string,
    options: NavigateOptions | undefined,
    force: boolean,
  ): Promise<void> => {
    const url = new URL(to, origin);

    if (!isClientNavigable(url)) {
      // `to` puede venir del usuario: un `javascript:` en `assign` ejecutaria su codigo
      if (!hasSafeRedirectProtocol(url.href)) {
        throw new Error(`[suamox-router] Blocked navigation to unsafe URL: ${url.href}`);
      }
      // Una carga completa la retiene `beforeunload`, no los bloqueadores
      window.location.assign(url.toString());
      return;
    }

    // Un `history.replaceState()` ajeno pudo cambiar la URL sin que el router se enterara
    if (restoringTo === null) {
      currentHref = window.location.href;
    }
    const blocker = force ? undefined : findBlocker(new URL(currentHref), url);
    if (blocker) {
      blocker.block(url, () => void navigateTo(url.href, options, true));
      return;
    }

    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    if (options?.replace) {
      window.history.replaceState({ [HISTORY_INDEX]: historyIndex }, "", nextUrl);
    } else {
      historyIndex += 1;
      window.history.pushState({ [HISTORY_INDEX]: historyIndex }, "", nextUrl);
      historyIndex = navigationIndex() ?? historyIndex;
    }
    currentHref = window.location.href;

    await renderLocation(url, { scroll: options?.scroll ?? true });
  };

  const navigate = (to: string, options?: NavigateOptions): Promise<void> =>
    navigateTo(to, options, false);

  const revalidateRoute = (): Promise<void> =>
    renderLocation(new URL(window.location.href), { scroll: false, revalidate: true });

  let lastPrefetchPath: string | null = null;

  const prefetchRoute = (url: URL): void => {
    if (url.origin !== window.location.origin) {
      return;
    }
    if (isSameDocumentHash(url)) {
      return;
    }
    const path = stripBase(url.pathname, base);
    // Un solo hover dispara decenas de mouseover: sin esto se re-casa la ruta,
    // y con ella el reroute de la app, en cada pasada del puntero
    if (path === lastPrefetchPath) {
      return;
    }
    lastPrefetchPath = path;

    const match = matchRoute(routes, path);
    if (!match || !match.route.load) {
      return;
    }
    const key = match.route.filePath ?? match.route.path;
    if (prefetched.has(key)) {
      return;
    }
    const loadPromise = resolveRouteModule(match.route)
      .then(() => {})
      .catch(() => {
        prefetched.delete(key);
        lastPrefetchPath = null;
      });
    prefetched.set(key, loadPromise);
  };

  const onClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0 || isModifiedEvent(event)) {
      return;
    }

    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const anchor = target.closest("a");
    if (!anchor || shouldIgnoreAnchor(anchor)) {
      return;
    }

    const href = anchor.getAttribute("href");
    if (!href || href.startsWith("mailto:") || href.startsWith("tel:")) {
      return;
    }

    const url = new URL(href, window.location.href);
    if (isSameDocumentHash(url)) {
      // El ancla la sigue el navegador; su `popstate` compara con la URL de justo antes
      if (restoringTo === null) {
        currentHref = window.location.href;
      }
      return;
    }
    if (!isClientNavigable(url)) {
      return;
    }

    event.preventDefault();
    void navigate(url.toString());
  };

  const onPrefetch = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const anchor = target.closest("a");
    if (!anchor || shouldIgnoreAnchor(anchor)) {
      return;
    }

    const href = anchor.getAttribute("href");
    if (!href || href.startsWith("mailto:") || href.startsWith("tel:")) {
      return;
    }

    const url = new URL(href, window.location.href);
    prefetchRoute(url);
  };

  const onPopState = (event: PopStateEvent): void => {
    let index = navigationIndex() ?? readHistoryIndex(event.state);
    const from = new URL(currentHref);
    const to = new URL(window.location.href);

    // Sin Navigation API, un ancla la crea el navegador sin estado: se sella aqui, en su
    // primer `popstate`, para que los saltos que la cruzan cuenten bien
    if (index === null && to.pathname === from.pathname && to.search === from.search) {
      index = to.href === from.href ? historyIndex : historyIndex + 1;
      const previous = event.state && typeof event.state === "object" ? event.state : {};
      window.history.replaceState({ ...previous, [HISTORY_INDEX]: index }, "");
    }

    // Cada espera dura un solo `popstate`: si llega otro, ya no se sabe donde esta
    const expectedRestore = restoringTo;
    const next = afterRestore;
    const accepted = proceedingTo;
    restoringTo = null;
    afterRestore = null;
    proceedingTo = null;

    // La vuelta atras de un bloqueo: la pantalla nunca cambio
    if (index !== null && index === expectedRestore) {
      historyIndex = index;
      next?.();
      return;
    }

    // Sin posicion (una entrada que no creo el router) no se sabe cuanto deshacer
    const delta = index === null ? 0 : index - historyIndex;
    const force = index !== null && index === accepted;
    const blocker = force || delta === 0 ? undefined : findBlocker(from, to);
    if (blocker && index !== null) {
      const target = index;
      restoringTo = historyIndex;
      window.history.go(-delta);
      blocker.block(to, () => {
        const run = (): void => {
          // Desde donde se este: el usuario pudo moverse con el dialogo abierto
          if (target === historyIndex) {
            return;
          }
          proceedingTo = target;
          window.history.go(target - historyIndex);
        };
        // Un `go()` antes de que termine el anterior se pierde
        if (restoringTo === null) {
          run();
        } else {
          afterRestore = run;
        }
      });
      return;
    }

    if (index !== null) {
      historyIndex = index;
    }
    currentHref = to.href;
    void renderLocation(to, { scroll: false });
  };

  // Registrar event listeners antes de la hidratacion para que los clicks
  // se intercepten mientras los modulos cargan (especialmente en dev)
  document.addEventListener("click", onClick);
  window.addEventListener("popstate", onPopState);
  if (prefetch) {
    document.addEventListener("mouseover", onPrefetch, true);
    document.addEventListener("focusin", onPrefetch, true);
    document.addEventListener("touchstart", onPrefetch, { passive: true, capture: true });
  }

  await renderLocation(new URL(window.location.href), { scroll: false, useInitialData: true });

  const instance: RouterInstance = {
    navigate,
    revalidate: revalidateRoute,
    dispose: () => {
      if (activeRouter === instance) {
        activeRouter = null;
      }
      document.removeEventListener("click", onClick);
      window.removeEventListener("popstate", onPopState);
      if (prefetch) {
        document.removeEventListener("mouseover", onPrefetch, true);
        document.removeEventListener("focusin", onPrefetch, true);
        document.removeEventListener("touchstart", onPrefetch, true);
      }
    },
  };

  activeRouter = instance;
  if (pendingRevalidation) {
    pendingRevalidation = false;
    void instance.revalidate();
  }
  return instance;
}
