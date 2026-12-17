import { describe, expect, it } from "vitest";

import { parsePortFlag } from "../src/args";

describe("parsePortFlag", () => {
  it("reads --port with a separate value", () => {
    expect(parsePortFlag(["--port", "3001"])).toEqual({ port: 3001, rest: [] });
  });

  it("reads --port=<n>", () => {
    expect(parsePortFlag(["--port=4321"])).toEqual({ port: 4321, rest: [] });
  });

  it("returns no port when the flag is absent and keeps the rest", () => {
    expect(parsePortFlag(["--host", "0.0.0.0"])).toEqual({
      port: undefined,
      rest: ["--host", "0.0.0.0"],
    });
  });

  it("rejects a missing, non-numeric or out-of-range port", () => {
    expect(() => parsePortFlag(["--port"])).toThrow(/Invalid --port/);
    expect(() => parsePortFlag(["--port", "abc"])).toThrow(/Invalid --port/);
    expect(() => parsePortFlag(["--port", "0"])).toThrow(/Invalid --port/);
    expect(() => parsePortFlag(["--port", "70000"])).toThrow(/Invalid --port/);
    expect(() => parsePortFlag(["--port", "30.5"])).toThrow(/Invalid --port/);
  });
});
