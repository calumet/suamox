import { resolve } from "node:path";

import { loadConfigFromFile, loadEnv } from "vite";

interface LoadedViteConfig {
  root?: string;
  envDir?: string | false;
  server?: { port?: number };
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
 * Una sola regla, la de Next: se carga el `.env` de la carpeta de la app y
 * nada mas. El `envDir` de Vite no mueve la carga: un monorepo lleva un
 * `.env` por aplicacion, y lo compartido llega por el entorno del proceso
 * (el shell, el CI o el gestor de secretos), que manda siempre sobre el
 * archivo. `envDir: false` sigue siendo el interruptor para no cargar nada.
 */
export async function loadAppEnv(options: LoadAppEnvOptions): Promise<void> {
  const { root, command, mode, portFlag, useConfigPort = false } = options;

  if (portFlag !== undefined) {
    process.env.PORT = String(portFlag);
  }

  const loaded = await loadConfigFromFile({ command, mode }, undefined, root, "silent");
  const config = (loaded?.config ?? {}) as LoadedViteConfig;

  if (config.envDir !== false) {
    const appDir = resolve(root, config.root ?? "");
    for (const [key, value] of Object.entries(loadEnv(mode, appDir, ""))) {
      process.env[key] ??= value;
    }
  }

  if (useConfigPort && process.env.PORT === undefined && typeof config.server?.port === "number") {
    process.env.PORT = String(config.server.port);
  }
}
