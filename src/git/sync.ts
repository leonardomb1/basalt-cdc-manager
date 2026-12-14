import type { Scheduler } from "../feeds/scheduler";
import { log } from "../log";
import { recentCommits } from "./github";
import { fetchVersion, Rejected } from "./version";

const STARTUP_RETRY = 10_000;

export class Sync {
  newestRejected = false;
  lastSuccess = 0;
  private rejected = new Set<string>();

  constructor(private scheduler: Scheduler, private every: number) {}

  async loop() {
    while (true) {
      try {
        await this.useNewestGoodCommit();
        this.lastSuccess = Date.now() / 1000;
      } catch (e) {
        log("error", "sync_failed", { error: (e as Error).message });
      }
      if (this.scheduler.commit) await Bun.sleep(this.every);
      else await Bun.sleep(Math.min(this.every, STARTUP_RETRY));
    }
  }

  private async useNewestGoodCommit() {
    const commits = await recentCommits();
    for (const commit of commits) {
      if (commit === this.scheduler.commit) break;
      if (this.rejected.has(commit)) continue;
      if (await this.tryCommit(commit)) break;
    }
    this.newestRejected = this.rejected.has(commits[0] ?? "");
  }

  private async tryCommit(commit: string) {
    try {
      this.scheduler.use(await fetchVersion(commit));
      return true;
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      this.rejected.add(commit);
      log("error", "rejected", { commit, why: e.message });
      return false;
    }
  }
}
