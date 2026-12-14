import { afterEach, beforeEach, expect, test } from "bun:test";
import { $ } from "bun";
import { fakeGithub } from "./support/fake-github";
import { empty, tempDir } from "./support/temp";

let hub: Awaited<ReturnType<typeof fakeGithub>>;
let work: string;
let app: { p: Bun.Subprocess<"ignore", "pipe", "inherit">; port: number; logs: any[] } | undefined;

beforeEach(async () => {
  hub = await fakeGithub();
  work = tempDir();
  await Bun.write(`${work}/.keep`, "");
});
afterEach(async () => {
  app?.p.kill("SIGKILL");
  await app?.p.exited;
  app = undefined;
  hub.stop();
  await empty(work);
});

function start(env: Record<string, string> = {}) {
  const free = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = free.port!;
  free.stop(true);
  const p = Bun.spawn(["bun", `${import.meta.dir}/../src/main.ts`], {
    env: { ...Bun.env, FEEDS_API: hub.url, FEEDS_REPO: "org/feeds", GITHUB_TOKEN: "git-secret", SYNC_MS: "200", WORK_DIR: `${work}/w`, PORT: `${port}`, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const logs: any[] = [];
  (async () => {
    let rest = "";
    for await (const b of p.stdout.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + b).split("\n");
      rest = lines.pop()!;
      logs.push(...lines.map((l) => JSON.parse(l)));
    }
  })();
  app = { p, port, logs };
}
const exists = (name: string) => Bun.file(`${work}/${name}.csv`).exists();
const metrics = async () => (await fetch(`http://localhost:${app!.port}/metrics`)).text();
async function until(what: string, ok: () => unknown, ms = 8_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await Promise.resolve().then(ok).catch(() => false)) return;
    await Bun.sleep(40);
  }
  throw new Error(`never saw: ${what}\n${app!.logs.map((l) => JSON.stringify(l)).join("\n")}`);
}
const copy = (name: string, rows = 3, header = "-- @cdc every=100ms idle=200ms") => `${header}\nLOAD INTO '${work}/${name}.csv' AS SELECT * FROM range(${rows});`;
const has = (line: string) => async () => (await metrics()).includes(line);
const logged = (what: string) => app!.logs.filter((l) => l.what === what);

test("runs each feed over and over, with lib/ shared and not a feed", async () => {
  await hub.commit({ "lib/n.sql": "EXPORT LET n = 7;", "wms/a.sql": copy("a"), "b.sql": `-- @cdc every=100ms\n@include 'lib/n.sql';\nLOAD INTO '${work}/b.csv' AS SELECT $n AS n;` });
  start();
  await until("several runs", () => logged("loaded").filter((l) => l.feed === "wms/a").length >= 3);
  await until("the include's value", async () => (await Bun.file(`${work}/b.csv`).text()).includes("7"));
  expect(await metrics()).not.toContain("lib/n");
  expect([...hub.state.tokens]).toEqual(["Bearer git-secret"]);
});

test("follows commits: edited, added and removed feeds, and cleans old versions", async () => {
  await hub.commit({ "a.sql": copy("a", 3), "b.sql": copy("b") });
  start();
  await until("a runs", async () => (await exists("a")) && (await exists("b")));
  const sha = await hub.commit({ "a.sql": copy("a", 5), "c.sql": copy("c") });
  await until("new version", has(`cdc_version_info{commit="${sha}"} 1`));
  await until("a has 5 rows and c exists", async () => (await Bun.file(`${work}/a.csv`).text()).trim().split("\n").length === 6 && (await exists("c")));
  expect(await metrics()).not.toContain('feed="b"');
  await until("one version on disk", async () => (await Array.fromAsync(new Bun.Glob("*/*").scan({ cwd: `${work}/w` }))).map((f) => f.split("/")[1]).sort().join() === "a.sql,c.sql");
});

test("a bad commit is refused whole and the good one keeps running", async () => {
  const good = await hub.commit({ "a.sql": copy("a") });
  start();
  await until("running", has(`commit="${good}"`));
  await hub.commit({ "a.sql": copy("a", 9), "b.sql": "-- @cdc evry=2s\nSELECT 1;", "c.sql": "SELECT nope(;" });
  await until("rejected", has("cdc_commit_rejected 1"));
  expect(logged("rejected")[0].why).toMatch(/b\.sql: unknown setting[\s\S]*c\.sql:/);
  expect(await metrics()).toContain(`commit="${good}"`);
  const n = logged("loaded").length;
  await until("still running", () => logged("loaded").length > n);
  const fixed = await hub.commit({ "a.sql": copy("a", 9) });
  await until("fixed", async () => (await has(`commit="${fixed}"`)()) && (await has("cdc_commit_rejected 0")()));
});

test("starts from the newest good commit when the newest is broken", async () => {
  await hub.commit({ "a.sql": copy("old") });
  const good = await hub.commit({ "a.sql": copy("a") });
  await hub.commit({ "a.sql": "SELECT nope(;" });
  start();
  await until("good version", has(`commit="${good}"`));
});

test("downloads broken commits once, not on every check", async () => {
  await hub.commit({ "a.sql": "SELECT nope(;" });
  await hub.commit({ "a.sql": "SELECT nope(;" });
  start();
  await until("both refused", () => logged("rejected").length === 2);
  await Bun.sleep(1_000);
  expect(hub.state.downloads).toBe(2);
});

test("keeps running while GitHub is down", async () => {
  await hub.commit({ "a.sql": copy("a") });
  start();
  await until("running", () => logged("loaded").length > 0);
  hub.state.down = true;
  await until("sync failure", () => logged("sync_failed").length > 0);
  const n = logged("loaded").length;
  await until("still running", () => logged("loaded").length > n + 1);
});

test("a run past its timeout halts the feed until it changes", async () => {
  await hub.commit({ "a.sql": copy("a", 100_000_000_000, "-- @cdc every=100ms timeout=700ms") });
  start();
  await until("halted", has('cdc_halted{feed="a"} 1'));
  await Bun.sleep(600);
  expect(await metrics()).toContain('cdc_runs_total{feed="a",result="timeout"} 1');
  await hub.commit({ "a.sql": copy("a") });
  await until("running again", async () => (await has('cdc_halted{feed="a"} 0')()) && logged("loaded").length > 0);
});

test("a removed feed stops, and starts again when added back", async () => {
  await hub.commit({ "a.sql": copy("a"), "b.sql": copy("b") });
  start();
  await until("both run", async () => (await exists("a")) && (await exists("b")));
  const without = await hub.commit({ "a.sql": copy("a") });
  await until("b removed", has(`commit="${without}"`));
  await Bun.sleep(300);
  const runs = () => logged("loaded").filter((l) => l.feed === "b").length;
  const before = runs();
  await Bun.sleep(600);
  expect(runs()).toBe(before);
  await hub.commit({ "a.sql": copy("a"), "b.sql": copy("b") });
  await until("b runs again", () => runs() > before);
});

test("pausing stops a feed and unpausing starts it", async () => {
  await hub.commit({ "a.sql": copy("a", 3, "-- @cdc paused=true") });
  start();
  await until("paused", has('cdc_paused{feed="a"} 1'));
  await Bun.sleep(400);
  expect(await exists("a")).toBe(false);
  await hub.commit({ "a.sql": copy("a") });
  await until("runs", () => exists("a"));
});

test("a failing feed backs off and leaves the others alone", async () => {
  await hub.commit({ "bad.sql": `LOAD INTO '${work}/x.csv' AS SELECT * FROM '${work}/missing.csv';`, "ok.sql": copy("ok") });
  start({ HEAVY_SLOTS: "1" });
  await until("failure", () => logged("failed").length > 0);
  await until("ok runs", () => logged("loaded").length > 2);
  expect(logged("failed")).toHaveLength(1);
  expect(logged("failed")[0]).toMatchObject({ feed: "bad", transient: false, wait_ms: 30_000 });
});

test("a feed cannot read the wrapper's Git token", async () => {
  const good = await hub.commit({ "a.sql": copy("a") });
  start();
  await until("running", has(`commit="${good}"`));
  await hub.commit({ "a.sql": "LET t = env('GITHUB_TOKEN'); SELECT $t AS t;" });
  await until("refused", () => logged("failed").length > 0);
  expect(logged("failed")[0].error).toContain("`GITHUB_TOKEN` is not set");
  expect(JSON.stringify(app!.logs)).not.toContain("git-secret");
});

test("reads secrets from files before each run", async () => {
  await Bun.write(`${work}/s/..v1/WORD`, "one\n");
  await $`ln -s ..v1 ${work}/s/..data && ln -s ..data/WORD ${work}/s/WORD`;
  await hub.commit({ "a.sql": `-- @cdc every=100ms\nLET w = env('WORD');\nLOAD INTO '${work}/a.csv' AS SELECT $w AS w;` });
  start({ SECRETS_DIR: `${work}/s` });
  const text = () => Bun.file(`${work}/a.csv`).text();
  await until("first value", async () => (await text()).includes("one"));
  await Bun.write(`${work}/s/..v2/WORD`, "two\n");
  await $`ln -sfn ..v2 ${work}/s/..data`;
  await until("second value", async () => (await text()).includes("two"));
});

test("SIGTERM stops a run in progress and exits cleanly", async () => {
  await hub.commit({ "a.sql": copy("a", 100_000_000_000, "-- @cdc timeout=10m"), "b.sql": copy("b") });
  start();
  await until("ready", async () => (await fetch(`http://localhost:${app!.port}/readyz`)).ok);
  await Bun.sleep(500);
  const t = Date.now();
  app!.p.kill("SIGTERM");
  expect(await app!.p.exited).toBe(0);
  expect(Date.now() - t).toBeLessThan(3_000);
});

test("shutdown force-kills a basalt that ignores the stop signal", async () => {
  const fake = `${work}/stubborn`;
  await Bun.write(fake, `#!/bin/bash\n[ "$1" = check ] && exit 0\ntrap '' TERM\necho $$ > ${work}/pid\nwhile true; do read -t 0.2 < <(:); done\n`);
  await $`chmod +x ${fake}`;
  await hub.commit({ "a.sql": "SELECT 1;" });
  start({ BASALT: fake });
  await until("it runs", () => Bun.file(`${work}/pid`).exists());
  const pid = (await Bun.file(`${work}/pid`).text()).trim();
  app!.p.kill("SIGTERM");
  const ended = await Promise.race([app!.p.exited, Bun.sleep(8_000).then(() => "still running")]);
  const alive = (await $`kill -0 ${pid}`.quiet().nothrow()).exitCode === 0;
  await $`kill -9 ${pid}`.quiet().nothrow();
  expect({ ended, alive }).toEqual({ ended: 0, alive: false });
}, 15_000);

async function countingBasalt() {
  const path = `${work}/counting`;
  await Bun.write(path, `#!/bin/bash\n[ "$1" = kernel ] && echo "$$ $PWD" >> ${work}/kernels\nexec ${Bun.env.BASALT ?? "basalt"} "$@"\n`);
  await $`chmod +x ${path}`;
  return path;
}
const kernels = async () => (await Bun.file(`${work}/kernels`).text()).trim().split("\n").map((l) => l.split(" ")[0]!);
const isAlive = async (pid: string) => (await $`kill -0 ${pid}`.quiet().nothrow()).exitCode === 0;
const runsOf = (feed: string) => logged("loaded").filter((l) => l.feed === feed).length;

test("each feed keeps one kernel of its own, closed when the feed is removed", async () => {
  const same = (name: string, n: number) => `-- @cdc every=100ms\nLET n = ${n};\nLOAD INTO '${work}/${name}.csv' AS SELECT $n AS n;`;
  await hub.commit({ "a.sql": same("a", 1), "b.sql": same("b", 2) });
  start({ BASALT: await countingBasalt() });
  await until("many runs", () => runsOf("a") > 4 && runsOf("b") > 4);
  const pids = await kernels();
  expect(new Set(pids).size).toBe(2);
  expect(pids).toHaveLength(2);
  expect(await Bun.file(`${work}/a.csv`).text()).toBe("n\n1\n");
  expect(await Bun.file(`${work}/b.csv`).text()).toBe("n\n2\n");
  await hub.commit({ "a.sql": same("a", 1) });
  await until("old kernels gone", async () => (await Promise.all(pids.map(isAlive))).every((alive) => !alive));
  await until("one kernel left", async () => (await Promise.all((await kernels()).map(isAlive))).filter(Boolean).length === 1);
  app!.p.kill("SIGTERM");
  expect(await app!.p.exited).toBe(0);
  expect((await Promise.all((await kernels()).map(isAlive))).some(Boolean)).toBe(false);
});

test("a kernel that died between runs is replaced", async () => {
  await hub.commit({ "a.sql": copy("a", 3, "-- @cdc every=500ms") });
  start({ BASALT: await countingBasalt() });
  await until("runs", () => runsOf("a") > 0);
  const [first] = await kernels();
  await $`kill -9 ${first}`;
  const before = runsOf("a");
  await until("runs again", () => runsOf("a") > before + 1);
  expect(await kernels()).toHaveLength(2);
  expect(logged("failed")).toHaveLength(0);
});
