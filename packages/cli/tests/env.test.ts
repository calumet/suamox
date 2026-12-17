import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { isExcludedEnvKey, loadAppEnv } from "../src/env";

const TOUCHED = [
  "PUERTO_COMPARTIDO",
  "SOLO_COMPARTIDA",
  "SOLO_APP",
  "EXCLUIDA_EXACTA",
  "COMA_LEGADO_URL",
  "COMA_ESCUELA_HOST",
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

  it("loads only the app .env when there is no shared envDir", async () => {
    const root = await writeApp("export default {};", {
      ".env": "SOLO_APP=de-la-app\n",
    });

    await loadAppEnv({ root, command: "serve", mode: "development" });

    expect(process.env.SOLO_APP).toBe("de-la-app");
  });

  it("loads the shared .env after the app one, so the app wins on shared keys", async () => {
    const root = await writeApp("export default { envDir: '.' };", {
      ".env": "PUERTO_COMPARTIDO=compartido\nSOLO_COMPARTIDA=si\n",
    });
    // La cascada carga dos directorios cuando envDir apunta a otro sitio; aqui
    // se simula con un monorepo: la app en un subdirectorio
    const { mkdir } = await import("node:fs/promises");
    const app = join(root, "apps", "portal");
    await mkdir(app, { recursive: true });
    await writeFile(join(app, "vite.config.ts"), "export default { envDir: '../..' };");
    await writeFile(join(app, ".env"), "PUERTO_COMPARTIDO=de-la-app\nSOLO_APP=si\n");

    await loadAppEnv({ root: app, command: "serve", mode: "development" });

    expect(process.env.PUERTO_COMPARTIDO).toBe("de-la-app");
    expect(process.env.SOLO_COMPARTIDA).toBe("si");
    expect(process.env.SOLO_APP).toBe("si");
  });

  it("does not load excluded keys from any .env file, but never touches the real environment", async () => {
    process.env.DEL_ENTORNO = "del-shell";
    process.env.EXCLUIDA_EXACTA = "tambien-del-shell";
    const root = await writeApp(
      "export default { suamox: { env: { exclude: ['EXCLUIDA_EXACTA', 'COMA_LEGADO_*', 'COMA_ESCUELA_HOST'] } } };",
      {
        ".env":
          "EXCLUIDA_EXACTA=del-archivo\nCOMA_LEGADO_URL=http://legado\nCOMA_ESCUELA_HOST=escuela\nDEL_ENTORNO=del-archivo\nSOLO_APP=si\n",
      },
    );

    await loadAppEnv({ root, command: "serve", mode: "development" });

    expect(process.env.COMA_LEGADO_URL).toBeUndefined();
    expect(process.env.COMA_ESCUELA_HOST).toBeUndefined();
    expect(process.env.SOLO_APP).toBe("si");
    // El entorno real manda: ni se pisa ni se excluye
    expect(process.env.DEL_ENTORNO).toBe("del-shell");
    expect(process.env.EXCLUIDA_EXACTA).toBe("tambien-del-shell");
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
