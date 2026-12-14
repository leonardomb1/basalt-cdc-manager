import type { Feed } from "./feeds/feed";
import type { Scheduler } from "./feeds/scheduler";
import type { Sync } from "./git/sync";

export function serve(port: number, scheduler: Scheduler, sync: Sync) {
  return Bun.serve({
    port,
    routes: {
      "/healthz": () => new Response("ok"),
      "/readyz": () => ready(scheduler.commit),
      "/metrics": () => new Response(metrics(scheduler, sync), { headers: { "content-type": "text/plain; version=0.0.4" } }),
    },
    fetch: () => new Response("not found", { status: 404 }),
  });
}

function ready(commit?: string) {
  if (!commit) return new Response("no feeds yet", { status: 503 });
  return new Response(commit);
}

function metrics({ feeds, commit }: Scheduler, sync: Sync) {
  const lines = [...feeds].flatMap(([name, feed]) => feedMetrics(name, feed));
  if (commit) lines.push(`cdc_version_info{commit="${commit}"} 1`);
  lines.push(`cdc_commit_rejected ${Number(sync.newestRejected)}`);
  lines.push(`cdc_last_sync_timestamp_seconds ${sync.lastSuccess}`);
  return lines.join("\n") + "\n";
}

function feedMetrics(name: string, feed: Feed) {
  if (!feed.script) return [];
  const label = `feed="${name.replace(/[\\"\n]/g, "_")}"`;
  const runs = Object.entries(feed.runs).map(([result, count]) => `cdc_runs_total{${label},result="${result}"} ${count}`);
  return [
    ...runs,
    `cdc_rows_total{${label}} ${feed.rows}`,
    `cdc_last_success_timestamp_seconds{${label}} ${feed.lastSuccess}`,
    `cdc_halted{${label}} ${Number(feed.state.halted)}`,
    `cdc_paused{${label}} ${Number(feed.script.settings.paused)}`,
  ];
}
