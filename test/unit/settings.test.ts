import { expect, test } from "bun:test";
import { defaults, parseSettings } from "../../src/feeds/settings";

test("no header takes the defaults", () => expect(parseSettings("SELECT 1;")).toEqual(defaults));
test("a header sets what it names", () =>
  expect(parseSettings("-- @cdc every=2s idle=1m timeout=30m paused=true\nSELECT 1;")).toEqual({ every: 2_000, idle: 60_000, timeout: 1_800_000, paused: true }));
test("idle follows a long every", () => expect(parseSettings("-- @cdc every=10m").idle).toBe(600_000));
for (const bad of ["-- @cdc evry=2s", "-- @cdc every=2", "-- @ccd every=2s", "-- @cdc every=2s=3", "-- @cdc every=0s", "-- @cdc every=5s every=6s", "-- @cdc every=10s idle=5s", "-- @cdcevery=2s", "-- @cdc timeout=48h", "-- @cdc paused=yes", "SELECT 1;\n-- @cdc every=2s"])
  test(`refuses ${JSON.stringify(bad)}`, () => expect(() => parseSettings(bad)).toThrow());
