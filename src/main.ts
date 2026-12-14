import { Scheduler } from "./feeds/scheduler";
import { Sync } from "./git/sync";
import { log } from "./log";
import { serve } from "./server";

function wholeNumber(name: string, fallback: number) {
  const value = Number(Bun.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a whole number above 0`);
  return value;
}

const stopping = new AbortController();
const scheduler = new Scheduler(stopping.signal, wholeNumber("POLL_SLOTS", 4), wholeNumber("HEAVY_SLOTS", 1));
const sync = new Sync(scheduler, wholeNumber("SYNC_MS", 60_000));

async function shutDown() {
  stopping.abort();
  await scheduler.settled();
  await scheduler.kernels.close();
  log("info", "stopped");
  process.exit(0);
}
process.on("SIGTERM", shutDown);
process.on("SIGINT", shutDown);

serve(wholeNumber("PORT", 9100), scheduler, sync);
await sync.loop();
