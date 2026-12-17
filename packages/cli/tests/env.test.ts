import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { isExcludedEnvKey, loadAppEnv } from "../src/env";

const TOUCHED = [
  "SOLO_APP",
  "EXCLUIDA_EXACTA",
  "COMA_LEGADO_URL",
  "COMA_ESCUELA_HOST",
  "COMA_ESCUELA_NUEVA",
  "DEL_ENTORNO",
  "PORT",
];

describe("isExcludedEnvKey", () => {
  it("matches exact names and * globs, nothing else", () => {
    expect(isExcludedEnvKey("COMA_LEGADO_URL", ["COMA_LEGADO_*"])).toBe(true);
    expect(isExcludedEnvKey("COMA_ESCUELA_HOST", ["COMA_ESCUELA_HOST"])).toBe(true);
    expect(isExcludedEnvKey("COMA_ESCUELA_HOST", ["COMA_LEGADO_*"])).toBe(false);
    expect(isExcludedEnvKey("OTRA", [])).toBe(false);
  });
});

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

  it("loads the .env from envDir, as it always has", async () => {
    const root = await writeApp("export default { envDir: '.' };", {
      ".env": "SOLO_APP=de-la-app\nCOMA_ESCUELA_HOST=escuela\n",
    });

    await loadAppEnv({ root, command: "serve", mode: "development" });

    expect(process.env.SOLO_APP).toBe("de-la-app");
    expect(process.env.COMA_ESCUELA_HOST).toBe("escuela");
  });

  it("does not load excluded keys or their families, but never touches the real environment", async () => {
    process.env.DEL_ENTORNO = "del-shell";
    process.env.EXCLUIDA_EXACTA = "tambien-del-shell";
    const root = await writeApp(
      "export default { suamox: { env: { exclude: ['EXCLUIDA_EXACTA', 'COMA_LEGADO_*', 'COMA_ESCUELA_*'] } } };",
      {
        ".env":
          "EXCLUIDA_EXACTA=del-archivo\nCOMA_LEGADO_URL=http://legado\nCOMA_ESCUELA_HOST=escuela\nCOMA_ESCUELA_NUEVA=nueva\nDEL_ENTORNO=del-archivo\nSOLO_APP=si\n",
      },
    );

    await loadAppEnv({ root, command: "serve", mode: "development" });

    expect(process.env.COMA_LEGADO_URL).toBeUndefined();
    expect(process.env.COMA_ESCUELA_HOST).toBeUndefined();
    // La familia excluida cubre tambien una clave que el archivo sumo despues
    expect(process.env.COMA_ESCUELA_NUEVA).toBeUndefined();
    expect(process.env.SOLO_APP).toBe("si");
    // El entorno real manda: ni se pisa ni se excluye
    expect(process.env.DEL_ENTORNO).toBe("del-shell");
    expect(process.env.EXCLUIDA_EXACTA).toBe("tambien-del-shell");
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
