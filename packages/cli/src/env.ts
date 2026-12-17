import { resolve } from "node:path";

import { loadConfigFromFile, loadEnv } from "vite";

/** La seccion `suamox` que una app puede declarar en su `vite.config.ts` */
interface SuamoxConfigSection {
  env?: {
    /** Claves que la CLI no carga desde los archivos `.env`. Acepta globs con `*` */
    exclude?: string[];
  };
}

interface LoadedViteConfig {
  root?: string;
  envDir?: string | false;
  server?: { port?: number };
  suamox?: SuamoxConfigSection;
}

const patternToRegExp = (pattern: string): RegExp =>
  new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("\\*", ".*")}$`);

/** Si una clave de `.env` esta excluida por los patrones que declaro la app */
export function isExcludedEnvKey(key: string, exclude: readonly string[]): boolean {
  return exclude.some((pattern) => patternToRegExp(pattern).test(key));
}

export interface LoadAppEnvOptions {
  /** Raiz de la aplicacion (donde vive su `vite.config.ts`) */
  root: string;
  command: "serve" | "build";
  mode: string;
  /** Puerto pedido con `--port`: manda sobre el entorno, el `.env` y la config */
  portFlag?: number;
  /** Tomar `server.port` de Vite si `PORT` no llego por ninguna otra via */
  useConfigPort?: boolean;
}

/**
 * Carga el entorno de la app en este proceso, porque `runSsg` corre aqui; el
 * servidor hijo hereda este mismo entorno.
 *
 * En un monorepo con un `.env` compartido (el `envDir` de la app apunta a la
 * raiz del repo), la carga es en cascada: primero el `.env` propio de la app y
 * despues el compartido, asi que ante una misma clave manda la de la app, y las
 * claves de `suamox.env.exclude` no se cargan desde ningun archivo. Lo que ya
 * trae el entorno manda siempre sobre los archivos y nunca se excluye.
 */
export async function loadAppEnv(options: LoadAppEnvOptions): Promise<void> {
  const { root, command, mode, portFlag, useConfigPort = false } = options;

  if (portFlag !== undefined) {
    process.env.PORT = String(portFlag);
  }

  const loaded = await loadConfigFromFile({ command, mode }, undefined, root, "silent");
  const config = (loaded?.config ?? {}) as LoadedViteConfig;

  if (config.envDir !== false) {
    const rawExclude = config.suamox?.env?.exclude;
    const exclude = Array.isArray(rawExclude)
      ? rawExclude.filter((pattern): pattern is string => typeof pattern === "string")
      : [];
    const appDir = resolve(root, config.root ?? "");
    const sharedDir = resolve(root, config.root ?? "", config.envDir ?? "");
    const dirs = appDir === sharedDir ? [appDir] : [appDir, sharedDir];

    for (const dir of dirs) {
      for (const [key, value] of Object.entries(loadEnv(mode, dir, ""))) {
        if (!isExcludedEnvKey(key, exclude)) {
          process.env[key] ??= value;
        }
      }
    }
  }

  if (useConfigPort && process.env.PORT === undefined && typeof config.server?.port === "number") {
    process.env.PORT = String(config.server.port);
  }
}
