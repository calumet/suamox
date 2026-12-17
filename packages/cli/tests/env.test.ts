import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { loadAppEnv } from "../src/env";

const TOUCHED = ["SOLO_COMPARTIDA", "SOLO_APP", "DEL_ENTORNO", "PORT"];

describe("loadAppEnv", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of TOUCHED) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of TOUCHED) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  });

  const writeApp = async (viteConfig: string, envFiles: Record<string, string>) => {
    const root = await mkdtemp(join(tmpdir(), "suamox-cli-"));
    await writeFile(join(root, "vite.config.ts"), viteConfig);
    for (const [name, content] of Object.entries(envFiles)) {
      await writeFile(join(root, name), content);
    }
    return root;
  };

  it("loads the app .env from its own folder", async () => {
    const root = await writeApp("export default {};", {
      ".env": "SOLO_APP=de-la-app\n",
    });

    await loadAppEnv({ root, command: "serve", mode: "development" });

    expect(process.env.SOLO_APP).toBe("de-la-app");
  });

  it("does not load a shared root .env in a monorepo, even when envDir points to it", async () => {
    // El monorepo comparte el .env en la raiz; la app vive en un subdirectorio
    const root = await writeApp("export default {};", {
      ".env": "SOLO_COMPARTIDA=si\nSOLO_APP=compartido\n",
    });
    const app = join(root, "apps", "portal");
    await mkdir(app, { recursive: true });
    await writeFile(join(app, "vite.config.ts"), "export default { envDir: '../..' };");
    await writeFile(join(app, ".env"), "SOLO_APP=de-la-app\n");

    await loadAppEnv({ root: app, command: "serve", mode: "development" });

    // Solo llega lo de la carpeta de la app: el compartido no se carga
    expect(process.env.SOLO_APP).toBe("de-la-app");
    expect(process.env.SOLO_COMPARTIDA).toBeUndefined();
  });

  it("never overrides what the real environment already brings", async () => {
    process.env.DEL_ENTORNO = "del-shell";
    const root = await writeApp("export default {};", {
      ".env": "DEL_ENTORNO=del-archivo\nSOLO_APP=si\n",
    });

    await loadAppEnv({ root, command: "serve", mode: "development" });

    expect(process.env.DEL_ENTORNO).toBe("del-shell");
    expect(process.env.SOLO_APP).toBe("si");
  });

  it("loads nothing when the app sets envDir: false", async () => {
    const root = await writeApp("export default { envDir: false };", {
      ".env": "SOLO_APP=de-la-app\n",
    });

    await loadAppEnv({ root, command: "serve", mode: "development" });

    expect(process.env.SOLO_APP).toBeUndefined();
  });

  it("applies --port over the environment and over server.port", async () => {
    const root = await writeApp("export default { server: { port: 4100 } };", {
      ".env": "PORT=4200\n",
    });

    await loadAppEnv({
      root,
      command: "serve",
      mode: "development",
      portFlag: 3001,
      useConfigPort: true,
    });

    expect(process.env.PORT).toBe("3001");
  });

  it("falls back to server.port from vite.config when PORT is nowhere", async () => {
    const root = await writeApp("export default { server: { port: 4100 } };", {});

    await loadAppEnv({ root, command: "serve", mode: "development", useConfigPort: true });

    expect(process.env.PORT).toBe("4100");
  });

  it("does not invent a PORT when useConfigPort is off", async () => {
    const root = await writeApp("export default { server: { port: 4100 } };", {});

    await loadAppEnv({ root, command: "build", mode: "production" });

    expect(process.env.PORT).toBeUndefined();
  });
});
