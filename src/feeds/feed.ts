import type { KernelPool } from "../basalt/pool";
import type { Script } from "../git/version";
import { log } from "../log";
import type { Slots } from "./slots";
import { fresh, next, type Outcome } from "./state";

type Shared = { stop: AbortSignal; kernels: KernelPool; poll: Slots; heavy: Slots };

export class Feed {
  script?: Script;
  state = fresh;
  runs = { loaded: 0, quiet: 0, failed: 0, timeout: 0, stopped: 0 };
  rows = 0;
  lastSuccess = 0;
  running?: Promise<Outcome>;
  private wake = () => {};

  constructor(private name: string, private shared: Shared) {
    this.loop();
  }

  update(script?: Script) {
    const changed = script?.hash !== this.script?.hash;
    this.script = script;
    if (!changed) return;
    this.state = fresh;
    this.wake();
  }

  private async loop() {
    while (!this.shared.stop.aborted) {
      if (this.runnable) {
        await this.sleep(await this.runOnce());
        continue;
      }
      const idle = this.sleep();
      await this.shared.kernels.release(this.name);
      await idle;
    }
  }

  private async runOnce() {
    using _slot = await this.takeSlot();
    const script = this.runnable;
    if (!script) return 0;

    this.running = this.shared.kernels.execute(script, this.shared.stop);
    const outcome = await this.running;
    this.count(outcome);

    const wait = this.settle(script, outcome);
    this.report(script, outcome, wait);
    return wait;
  }

  private get runnable() {
    if (this.shared.stop.aborted || this.state.halted || this.script?.settings.paused) return undefined;
    return this.script;
  }

  private takeSlot() {
    if (this.state.first) return this.shared.heavy.take();
    return this.shared.poll.take();
  }

  private count(outcome: Outcome) {
    this.runs[outcome.kind]++;
    if (outcome.kind === "loaded") this.rows += outcome.rows;
    if (outcome.kind === "loaded" || outcome.kind === "quiet") this.lastSuccess = Date.now() / 1000;
  }

  private settle(script: Script, outcome: Outcome) {
    if (script.hash !== this.script?.hash) return 0;
    const { state, wait } = next(this.state, outcome, script.settings);
    this.state = state;
    return wait;
  }

  private report({ name, commit }: Script, { kind, ...details }: Outcome, wait: number) {
    const fields = { feed: name, commit, ...details, wait_ms: wait };
    if (kind === "loaded") log("info", kind, fields);
    if (kind === "failed" || kind === "timeout") log("error", kind, fields);
  }

  private async sleep(ms?: number) {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.wake = resolve;
    if (ms !== undefined) setTimeout(resolve, ms);
    await promise;
  }
}
