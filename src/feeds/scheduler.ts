import { KernelPool } from "../basalt/pool";
import { remove } from "../git/files";
import type { Version } from "../git/version";
import { log } from "../log";
import { Feed } from "./feed";
import { Slots } from "./slots";

export class Scheduler {
  readonly feeds = new Map<string, Feed>();
  readonly kernels = new KernelPool();
  readonly poll: Slots;
  readonly heavy: Slots;
  private version?: Version;

  constructor(readonly stop: AbortSignal, poll: number, heavy: number) {
    this.poll = new Slots(poll);
    this.heavy = new Slots(heavy);
  }

  get commit() {
    return this.version?.commit;
  }

  use(version: Version) {
    const old = this.version;
    this.version = version;

    const scripts = new Map(version.scripts.map((script) => [script.name, script]));
    for (const name of scripts.keys()) {
      if (!this.feeds.has(name)) this.feeds.set(name, new Feed(name, this));
    }
    for (const [name, feed] of this.feeds) feed.update(scripts.get(name));

    log("info", "version", { commit: version.commit, feeds: [...scripts.keys()] });
    if (old) this.removeWhenUnused(old);
  }

  async settled() {
    await Promise.all([...this.feeds.values()].map((feed) => feed.running));
  }

  private async removeWhenUnused(old: Version) {
    await this.settled();
    await remove(old.files).catch((e) => log("warn", "cleanup_failed", { error: e.message }));
  }
}
