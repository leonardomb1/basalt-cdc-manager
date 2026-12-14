import { expect, test } from "bun:test";
import { defaults } from "../../src/feeds/settings";
import { fresh, next, type Outcome, type State } from "../../src/feeds/state";

const settings = { ...defaults, every: 5_000, idle: 30_000 };
const waits = (outcome: Outcome, times: number, from: State = fresh) => {
  let state = from;
  return Array.from({ length: times }, () => {
    const step = next(state, outcome, settings);
    state = step.state;
    return step.wait;
  });
};
const failed = (transient: boolean): Outcome => ({ kind: "failed", ms: 1, transient, error: "x" });

test("loaded rows run again after every", () => expect(waits({ kind: "loaded", ms: 1, rows: 2 }, 3)).toEqual([5_000, 5_000, 5_000]));
test("quiet runs wait longer, up to idle", () => expect(waits({ kind: "quiet", ms: 1 }, 4)).toEqual([10_000, 20_000, 30_000, 30_000]));
test("transient failures retry soon, then slower", () => expect(waits(failed(true), 8).slice(0, 3)).toEqual([5_000, 10_000, 20_000]));
test("failures never wait over 5 minutes", () => expect(waits(failed(false), 40)).toEqual([30_000, 60_000, 120_000, 240_000, ...Array(36).fill(300_000)]));
test("a success clears failures and leaves the heavy slot", () =>
  expect(next({ ...fresh, failures: 4 }, { kind: "quiet", ms: 1 }, settings).state).toEqual({ first: false, halted: false, failures: 0, quiet: 1 }));
test("a failure keeps a first load in the heavy slot", () => expect(next(fresh, failed(true), settings).state.first).toBe(true));
test("a timeout halts", () => expect(next(fresh, { kind: "timeout", ms: 1 }, settings).state.halted).toBe(true));
