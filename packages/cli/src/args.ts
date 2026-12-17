const toPort = (value: string | undefined): number => {
  const port = Number(value);
  if (
    value === undefined ||
    value.trim() === "" ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error(
      `[suamox] Invalid --port value: ${value ?? "(missing)"}. ` +
        "Expected an integer between 1 and 65535.",
    );
  }
  return port;
};

/**
 * Extrae `--port <n>` (o `--port=<n>`) de los argumentos de `dev` y `preview`.
 * El resto pasa tal cual: la CLI lo ignora, como hasta ahora.
 */
export function parsePortFlag(args: string[]): { port?: number; rest: string[] } {
  let port: number | undefined;
  const rest: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--port") {
      port = toPort(args[++i]);
    } else if (arg.startsWith("--port=")) {
      port = toPort(arg.slice("--port=".length));
    } else {
      rest.push(arg);
    }
  }

  return { port, rest };
}
