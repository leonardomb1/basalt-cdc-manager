import type { Settings } from "./settings";

export type Outcome =
  | { kind: "loaded"; ms: number; rows: number }
  | { kind: "quiet"; ms: number }
  | { kind: "failed"; ms: number; transient: boolean; error: string }
  | { kind: "timeout"; ms: number }
  | { kind: "stopped"; ms: number };

export type State = { first: boolean; halted: boolean; failures: number; quiet: number };

export const fresh: State = { first: true, halted: false, failures: 0, quiet: 0 };

const MAX_RETRY = 300_000;
const backoff = (base: number, times: number, max: number) => Math.min(base * 2 ** Math.min(times, 20), max);

function retryBase(transient: boolean, every: number) {
  if (transient) return Math.max(every, 1_000);
  return 30_000;
}

export function next(state: State, outcome: Outcome, { every, idle }: Settings): { state: State; wait: number } {
  switch (outcome.kind) {
    case "loaded":
      return { state: { ...fresh, first: false }, wait: every };
    case "quiet": {
      const quiet = state.quiet + 1;
      return { state: { ...fresh, first: false, quiet }, wait: backoff(every, quiet, idle) };
    }
    case "failed": {
      const base = retryBase(outcome.transient, every);
      return { state: { ...state, failures: state.failures + 1 }, wait: backoff(base, state.failures, MAX_RETRY) };
    }
    case "timeout":
      return { state: { ...state, halted: true }, wait: 0 };
    case "stopped":
      return { state, wait: 0 };
  }
}
