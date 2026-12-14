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

describe("useBlocker", () => {
  let router: RouterInstance | null = null;
  let host: Root | null = null;
  let blocker: Blocker;
  let blockerB: Blocker;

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

  const path = () => window.location.pathname;
  const text = () => document.getElementById("root")!.textContent;

  beforeEach(async () => {
    window.history.replaceState(null, "", "/");
    document.body.innerHTML = '<div id="root"></div><div id="host"></div><a href="/a">a</a>';
    host = createRoot(document.getElementById("host")!);
    await act(async () => {
      router = await startRouter({ routes, prefetch: false });
    });
  });

  afterEach(async () => {
    await act(async () => host?.unmount());
    router?.dispose();
    router = null;
    vi.restoreAllMocks();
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
    const go = window.history.go.bind(window.history);
    const pending: number[] = [];
    vi.spyOn(window.history, "go").mockImplementation((delta) => {
      pending.push(delta ?? 0);
    });

    await act(async () => window.history.back());
    expect(pending).toEqual([1]);
    await act(async () => blocker.proceed());
    // El segundo `go()` no sale hasta que llega el `popstate` del primero
    expect(pending).toEqual([1]);

    await act(async () => go(pending.shift()));
    expect(pending).toEqual([-1]);
    await act(async () => go(pending.shift()));
    expect(path()).toBe("/");
    expect(text()).toBe("pagina /");
  });

  // happy-dom no crea entradas al pulsar un ancla; Chromium las crea con `state: null` y `popstate`
  const clickAnchor = (hash: string) => {
    const anchor = document.createElement("a");
    anchor.href = hash;
    // Despues del router, que escucha en `document`: la entrada se crea a mano
    window.addEventListener("click", (event) => event.preventDefault(), { once: true });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.history.pushState(null, "", hash);
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
  };

  it("un popstate ajeno cancela la espera de la vuelta y su proceed()", async () => {
    await act(async () => router!.navigate("/a"));
    await act(async () => router!.navigate("/b"));
    await mount(createElement(Editor, { when: true }));
    // La vuelta se pierde, como en Chromium con dos Atrás seguidos
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});

    await act(async () => window.history.back());
    await act(async () => blocker.proceed());
    go.mockRestore();

    await act(async () => window.history.back());
    // Se vuelve a preguntar y el `proceed()` viejo no se ejecuta con la vuelta nueva
    expect(path()).toBe("/b");
    expect(text()).toBe("pagina /b");
    expect(blocker.state).toBe("blocked");
    expect(blocker.to?.pathname).toBe("/");
  });

  it("un replaceState ajeno antes de un ancla no descuadra las posiciones", async () => {
    window.history.replaceState(window.history.state, "", "/?q=a");
    await act(async () => clickAnchor("#s"));
    await act(async () => router!.navigate("/a"));
    await mount(createElement(Editor, { when: true }));

    await act(async () => window.history.back());
    expect(path()).toBe("/a");
    expect(blocker.to?.hash).toBe("#s");
  });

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

  it("replace conserva la posición de la entrada", async () => {
    await act(async () => router!.navigate("/a"));
    await act(async () => router!.navigate("/b", { replace: true }));
    expect(window.history.state).toEqual({ suamoxIndex: 1 });
    await mount(createElement(Editor, { when: true }));

    await act(async () => window.history.back());
    expect(path()).toBe("/b");
    expect(blocker.to?.pathname).toBe("/");
  });

  it("al arrancar suma la posición sin perder el estado que había", async () => {
    router!.dispose();
    window.history.replaceState({ ajeno: 1 }, "", "/");
    await act(async () => {
      router = await startRouter({ routes, prefetch: false });
    });
    expect(window.history.state).toEqual({ ajeno: 1, suamoxIndex: 0 });
  });

  it("deja pasar una entrada que no creó el router", async () => {
    await mount(createElement(Editor, { when: true }));
    window.history.pushState(null, "", "/b");

    await act(async () => window.history.back());
    await act(async () => window.history.forward());
    expect(path()).toBe("/b");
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
