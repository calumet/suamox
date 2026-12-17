/// <reference lib="dom" />
// @vitest-environment happy-dom
import type { RouteRecord } from "@calumet/suamox";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  startRouter,
  useBlocker,
  type Blocker,
  type BlockerFunction,
  type RouterInstance,
} from "../src/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const page = (path: string): RouteRecord => ({
  path,
  filePath: `pages${path}.tsx`,
  component: () => createElement("p", null, `pagina ${path}`),
  csr: true,
  params: [],
  isCatchAll: false,
  isIndex: path === "/",
  priority: 0,
});

const routes = [page("/"), page("/a"), page("/b")];

/**
 * happy-dom no trae Navigation API: esta lleva la posicion de cada entrada como el
 * navegador, a partir de la entrada actual. Devuelve el `go()` que la mueve.
 */
const installNavigation = (): ((delta: number) => void) => {
  const history = window.history;
  const urls = [window.location.href];
  let index = 0;
  const listeners = new Set<(event: Event) => void>();
  const change = (navigationType: string) => {
    for (const listener of listeners) {
      listener(Object.assign(new Event("currententrychange"), { navigationType }));
    }
  };
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  const go = history.go.bind(history);

  vi.spyOn(history, "pushState").mockImplementation((state, unused, url) => {
    push(state, unused, url);
    urls.splice(index + 1, urls.length, window.location.href);
    index += 1;
    change("push");
  });
  vi.spyOn(history, "replaceState").mockImplementation((state, unused, url) => {
    replace(state, unused, url);
    urls[index] = window.location.href;
    change("replace");
  });
  // happy-dom dispara el `popstate` dentro de `go()`: la posicion se mueve antes
  const traverse = (delta = 0) => {
    const target = index + delta;
    if (delta !== 0 && target >= 0 && target < urls.length) {
      index = target;
      go(delta);
    }
  };
  vi.spyOn(history, "go").mockImplementation(traverse);
  vi.spyOn(history, "back").mockImplementation(() => traverse(-1));
  vi.spyOn(history, "forward").mockImplementation(() => traverse(1));

  Object.defineProperty(window, "navigation", {
    configurable: true,
    value: {
      get currentEntry() {
        return { index };
      },
      entries: () => urls.map((url) => ({ url })),
      addEventListener: (_type: string, listener: (event: Event) => void) => {
        listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: (event: Event) => void) => {
        listeners.delete(listener);
      },
    },
  });
  return traverse;
};

describe("useBlocker", () => {
  let router: RouterInstance | null = null;
  let host: Root | null = null;
  let blocker: Blocker;
  let blockerB: Blocker;
  let traverse: (delta: number) => void;

  function Editor({ when }: { when: boolean | BlockerFunction }) {
    blocker = useBlocker(when);
    return null;
  }

  function OtherEditor({ when }: { when: boolean | BlockerFunction }) {
    blockerB = useBlocker(when);
    return null;
  }

  const mount = async (...children: ReturnType<typeof createElement>[]) => {
    await act(async () => {
      host!.render(createElement("div", null, ...children));
    });
  };

  const start = async () => {
    await act(async () => {
      router = await startRouter({ routes, prefetch: false });
    });
  };

  const path = () => window.location.pathname;
  const text = () => document.getElementById("root")!.textContent;

  beforeEach(async () => {
    window.history.replaceState(null, "", "/");
    document.body.innerHTML = '<div id="root"></div><div id="host"></div><a href="/a">a</a>';
    host = createRoot(document.getElementById("host")!);
    traverse = installNavigation();
    await start();
  });

  afterEach(async () => {
    await act(async () => host?.unmount());
    router?.dispose();
    router = null;
    vi.restoreAllMocks();
    delete (window as { navigation?: unknown }).navigation;
    document.body.innerHTML = "";
  });

  it("retiene un enlace interno y lo sigue con proceed()", async () => {
    await mount(createElement(Editor, { when: true }));

    await act(async () => document.querySelector("a")!.click());
    expect(path()).toBe("/");
    expect(blocker.state).toBe("blocked");
    expect(blocker.to?.pathname).toBe("/a");

    await act(async () => blocker.proceed());
    expect(path()).toBe("/a");
    expect(text()).toBe("pagina /a");
    expect(blocker.state).toBe("unblocked");
  });

  it("reset() deja la pantalla donde estaba", async () => {
    await mount(createElement(Editor, { when: true }));

    await act(async () => router!.navigate("/a"));
    expect(blocker.state).toBe("blocked");

    await act(async () => blocker.reset());
    expect(blocker.state).toBe("unblocked");
    expect(path()).toBe("/");
    expect(text()).toBe("pagina /");
  });

  it("le pasa al predicado de donde sale y a donde va", async () => {
    const when = vi.fn<BlockerFunction>(({ to }) => to.pathname === "/b");
    await mount(createElement(Editor, { when }));

    await act(async () => router!.navigate("/a?x=1"));
    expect(path()).toBe("/a");
    expect(when).toHaveBeenCalledTimes(1);
    expect(when.mock.calls[0][0].from.pathname).toBe("/");
    expect(when.mock.calls[0][0].to.search).toBe("?x=1");

    await act(async () => router!.navigate("/b"));
    expect(path()).toBe("/a");
    expect(blocker.to?.pathname).toBe("/b");
  });

  it("no pregunta si solo cambia el ancla", async () => {
    const when = vi.fn(() => true);
    await mount(createElement(Editor, { when }));

    await act(async () => router!.navigate("/#seccion"));
    expect(window.location.hash).toBe("#seccion");
    expect(when).not.toHaveBeenCalled();
  });

  it("deshace el atrás y lo rehace con proceed()", async () => {
    await act(async () => router!.navigate("/a"));
    await mount(createElement(Editor, { when: true }));

    await act(async () => window.history.back());
    expect(path()).toBe("/a");
    expect(text()).toBe("pagina /a");
    expect(blocker.state).toBe("blocked");
    expect(blocker.to?.pathname).toBe("/");

    await act(async () => blocker.proceed());
    expect(path()).toBe("/");
    expect(text()).toBe("pagina /");
    expect(blocker.state).toBe("unblocked");

    // El adelante vuelve a preguntar
    await act(async () => window.history.forward());
    expect(path()).toBe("/");
    expect(blocker.to?.pathname).toBe("/a");
  });

  it("proceed() antes de que termine la vuelta espera a que termine", async () => {
    await act(async () => router!.navigate("/a"));
    await mount(createElement(Editor, { when: true }));
    // En un navegador `go()` es asincrono; happy-dom dispara el `popstate` en el acto
    const pending: number[] = [];
    vi.mocked(window.history.go).mockImplementation((delta) => {
      pending.push(delta ?? 0);
    });

    await act(async () => window.history.back());
    expect(pending).toEqual([1]);
    await act(async () => blocker.proceed());
    // El segundo `go()` no sale hasta que llega el `popstate` del primero
    expect(pending).toEqual([1]);

    await act(async () => traverse(pending.shift()!));
    expect(pending).toEqual([-1]);
    await act(async () => traverse(pending.shift()!));
    expect(path()).toBe("/");
    expect(text()).toBe("pagina /");
  });

  // Chromium crea la entrada de un ancla con `state: null` y le dispara `popstate`
  const clickAnchor = (hash: string) => {
    window.history.pushState(null, "", hash);
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
  };

  it("cuenta las anclas al saltar varias entradas", async () => {
    await act(async () => router!.navigate("/a"));
    await act(async () => clickAnchor("#s"));
    await act(async () => router!.navigate("/b"));
    await mount(createElement(Editor, { when: true }));

    await act(async () => window.history.go(-3));
    expect(path()).toBe("/b");
    expect(text()).toBe("pagina /b");
    expect(blocker.to?.pathname).toBe("/");

    await act(async () => blocker.proceed());
    expect(path()).toBe("/");
    expect(text()).toBe("pagina /");

    // Adelante cruzando el ancla tambien pregunta
    await act(async () => window.history.go(3));
    expect(path()).toBe("/");
    expect(blocker.to?.pathname).toBe("/b");
  });

  it("un popstate ajeno cancela la espera de la vuelta y su proceed()", async () => {
    await act(async () => router!.navigate("/a"));
    await act(async () => router!.navigate("/b"));
    await mount(createElement(Editor, { when: true }));
    // La vuelta se pierde, como en Chromium con dos Atrás seguidos
    const go = vi.mocked(window.history.go).mockImplementation(() => {});

    await act(async () => window.history.back());
    await act(async () => blocker.proceed());
    go.mockImplementation(traverse);

    await act(async () => window.history.back());
    // Se vuelve a preguntar y el `proceed()` viejo no se ejecuta con la vuelta nueva
    expect(path()).toBe("/b");
    expect(text()).toBe("pagina /b");
    expect(blocker.state).toBe("blocked");
    expect(blocker.to?.pathname).toBe("/");
  });

  it("la vuelta respeta un pushState propio de la aplicación", async () => {
    await act(async () => router!.navigate("/a"));
    await act(async () => router!.navigate("/b"));
    window.history.pushState({ modal: true }, "", "/b?modal=1");
    await mount(createElement(Editor, { when: true }));

    await act(async () => window.history.go(-2));
    expect(window.location.search).toBe("?modal=1");
    expect(blocker.to?.pathname).toBe("/a");
    expect(blocker.to?.search).toBe("");
  });

  it("proceed() lleva al destino aunque el usuario se haya movido con el diálogo abierto", async () => {
    await act(async () => router!.navigate("/a"));
    await act(async () => router!.navigate("/b"));
    await mount(createElement(Editor, { when: ({ to }: { to: URL }) => to.pathname === "/" }));

    await act(async () => window.history.go(-2));
    expect(path()).toBe("/b");
    expect(blocker.state).toBe("blocked");

    await act(async () => window.history.back());
    expect(path()).toBe("/a");

    await act(async () => blocker.proceed());
    expect(path()).toBe("/");
    expect(text()).toBe("pagina /");
  });

  it("proceed() navega al destino si un push podó su entrada", async () => {
    await act(async () => router!.navigate("/a"));
    await act(async () => router!.navigate("/b"));
    await act(async () => window.history.go(-2));
    await mount(createElement(Editor, { when: ({ to }: { to: URL }) => to.pathname === "/b" }));

    await act(async () => window.history.go(2));
    expect(path()).toBe("/");
    expect(blocker.to?.pathname).toBe("/b");

    // Una navegacion permitida con el dialogo abierto borra las entradas de delante
    await act(async () => router!.navigate("/a"));
    await act(async () => blocker.proceed());
    expect(path()).toBe("/b");
    expect(text()).toBe("pagina /b");
  });

  it("replace no descuadra las posiciones", async () => {
    await act(async () => router!.navigate("/a"));
    await act(async () => router!.navigate("/b", { replace: true }));
    await mount(createElement(Editor, { when: true }));

    await act(async () => window.history.back());
    expect(path()).toBe("/b");
    expect(blocker.to?.pathname).toBe("/");
  });

  it("sin Navigation API retiene los enlaces pero no atrás ni adelante", async () => {
    router!.dispose();
    vi.restoreAllMocks();
    delete (window as { navigation?: unknown }).navigation;
    document
      .getElementById("root")!
      .replaceWith(Object.assign(document.createElement("div"), { id: "root" }));
    await start();
    await act(async () => router!.navigate("/a"));
    await mount(createElement(Editor, { when: true }));

    await act(async () => window.history.back());
    expect(path()).toBe("/");
    expect(text()).toBe("pagina /");
    expect(blocker.state).toBe("unblocked");

    await act(async () => router!.navigate("/b"));
    expect(path()).toBe("/");
    expect(blocker.to?.pathname).toBe("/b");
  });

  it("una navegación retenida nueva le quita la suya al bloqueador anterior", async () => {
    await mount(
      createElement(Editor, { key: "a", when: ({ to }: { to: URL }) => to.pathname === "/a" }),
      createElement(OtherEditor, { key: "b", when: ({ to }: { to: URL }) => to.pathname === "/b" }),
    );

    await act(async () => router!.navigate("/a"));
    expect(blocker.state).toBe("blocked");

    await act(async () => router!.navigate("/b"));
    expect(blockerB.state).toBe("blocked");
    expect(blocker.state).toBe("unblocked");
  });

  it("el primer bloqueador que retiene se queda con la navegación", async () => {
    const second = vi.fn(() => true);
    await mount(
      createElement(Editor, { key: "a", when: true }),
      createElement(OtherEditor, { key: "b", when: second }),
    );

    await act(async () => router!.navigate("/a"));
    expect(blocker.state).toBe("blocked");
    expect(blockerB.state).toBe("unblocked");
    expect(second).not.toHaveBeenCalled();
  });

  it("al desmontarse deja de retener", async () => {
    await mount(createElement(Editor, { when: true }));
    await mount();

    await act(async () => router!.navigate("/a"));
    expect(path()).toBe("/a");
  });

  it("lee el valor más reciente de `when`", async () => {
    await mount(createElement(Editor, { when: true }));
    await mount(createElement(Editor, { when: false }));

    await act(async () => router!.navigate("/a"));
    expect(path()).toBe("/a");
  });
});
