import { check } from "../basalt/command";
import { parseSettings, type Settings } from "../feeds/settings";
import { remove, unpack } from "./files";
import { download } from "./github";

export type Script = { name: string; commit: string; file: string; hash: string; settings: Settings };
export type Version = { commit: string; files: string[]; scripts: Script[] };

export class Rejected extends Error {}

const WORK = Bun.env.WORK_DIR ?? "/tmp/cdc";

export async function fetchVersion(commit: string): Promise<Version> {
  const dir = `${WORK}/${Bun.randomUUIDv7()}`;
  const files = await unpack(await download(commit), dir);
  try {
    return { commit, files, scripts: await readScripts(commit, dir, files) };
  } catch (e) {
    await remove(files);
    throw e;
  }
}

async function readScripts(commit: string, dir: string, files: string[]) {
  const paths = files.map((file) => file.slice(dir.length + 1)).filter((path) => path.endsWith(".sql")).sort();
  const texts = new Map<string, string>();
  for (const path of paths) texts.set(path, await Bun.file(`${dir}/${path}`).text());

  const isLib = (path: string) => path.split("/").includes("lib");
  const shared = paths.filter(isLib).map((path) => texts.get(path));

  const scripts: Script[] = [];
  const problems: string[] = [];
  for (const [path, sql] of texts) {
    if (isLib(path)) continue;
    const file = `${dir}/${path}`;
    try {
      const settings = parseSettings(sql);
      await check(file);
      const hash = Bun.hash(JSON.stringify([sql, shared])).toString(36);
      scripts.push({ name: path.slice(0, -".sql".length), commit, file, hash, settings });
    } catch (e) {
      problems.push(`${path}: ${(e as Error).message.replaceAll(`${dir}/`, "")}`);
    }
  }

  if (problems.length > 0) throw new Rejected(problems.join("\n"));
  if (scripts.length === 0) throw new Rejected("the commit has no feeds");
  return scripts;
}
