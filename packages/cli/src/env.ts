import { resolve } from "node:path";

import { loadConfigFromFile, loadEnv } from "vite";

/** La seccion `suamox` que una app puede declarar en su `vite.config.ts` */
interface SuamoxConfigSection {
  env?: {
    /** Claves que la CLI no carga desde el archivo `.env`. Acepta globs con `*` */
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
 * Carga el `.env` de la app en este proceso, porque `runSsg` corre aqui; el
 * servidor hijo lo hereda. Lo que ya trae el entorno manda sobre el archivo.
 *
 * Si un monorepo comparte el archivo (el `envDir` apunta a la raiz del repo),
 * una app puede declarar `suamox.env.exclude` en su `vite.config.ts` para no
 * cargar las claves de otra app. Nombrar las variables por familia
 * (`COMA_ESCUELA_*`, `COMA_LEGADO_*`) y excluir la familia entera cubre
 * tambien las claves que esa familia sume despues. La exclusion solo filtra
 * el archivo: el entorno del proceso nunca se toca.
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
    const envDir = resolve(root, config.root ?? "", config.envDir ?? "");
    for (const [key, value] of Object.entries(loadEnv(mode, envDir, ""))) {
      if (!isExcludedEnvKey(key, exclude)) {
        process.env[key] ??= value;
      }
    }
  }

  if (useConfigPort && process.env.PORT === undefined && typeof config.server?.port === "number") {
    process.env.PORT = String(config.server.port);
  }
}
