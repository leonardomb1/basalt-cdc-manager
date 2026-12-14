import type { Outcome } from "../feeds/state";
import type { Script } from "../git/version";
import { environment } from "./command";
import { Kernel, type Status } from "./kernel";

export class KernelPool {
  private kernels = new Map<string, Kernel>();

  async execute(script: Script, stop: AbortSignal): Promise<Outcome> {
    const started = performance.now();
    let outcome: Outcome;
    try {
      const kernel = await this.kernelFor(script);
      outcome = await runWithLimit(kernel, script.settings.timeout, stop);
    } catch (e) {
      outcome = { kind: "failed", ms: 0, transient: false, error: (e as Error).message };
    }
    if (outcome.kind !== "loaded" && outcome.kind !== "quiet") await this.release(script.name);
    return { ...outcome, ms: Math.round(performance.now() - started) };
  }

  async release(name: string) {
    const kernel = this.kernels.get(name);
    this.kernels.delete(name);
    await kernel?.close();
  }

  async close() {
    await Promise.all([...this.kernels.keys()].map((name) => this.release(name)));
  }

  private async kernelFor(script: Script) {
    const env = await environment();
    const current = this.kernels.get(script.name);
    if (current?.fits(script, env)) return current;

    await this.release(script.name);
    const kernel = new Kernel(script, env);
    this.kernels.set(script.name, kernel);
    return kernel;
  }
}

async function runWithLimit(kernel: Kernel, timeout: number, stop: AbortSignal): Promise<Outcome> {
  let timedOut = false;
  const close = () => kernel.close();
  const limit = setTimeout(() => {
    timedOut = true;
    close();
  }, timeout);
  stop.addEventListener("abort", close);
  if (stop.aborted) close();

  const status = await kernel.run().finally(() => {
    clearTimeout(limit);
    stop.removeEventListener("abort", close);
  });

  if (status.ok) return success(status);
  if (stop.aborted) return { kind: "stopped", ms: 0 };
  if (timedOut) return { kind: "timeout", ms: 0 };
  const { msg = "cancelled", transient = false } = status.error ?? {};
  return { kind: "failed", ms: 0, transient, error: msg };
}

function success({ rows_loaded: rows = 0 }: Status): Outcome {
  if (rows === 0) return { kind: "quiet", ms: 0 };
  return { kind: "loaded", ms: 0, rows };
}
