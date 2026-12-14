import type { Script } from "../git/version";
import { log } from "../log";
import { BIN } from "./command";
import { readFrames } from "./frames";

const COMMAND = [BIN, "kernel", "-j", "1", "--format", "json", "--log-format", "json"];
const KILL_AFTER = 5_000;

export type Status = { ok: boolean; rows_loaded?: number; error?: { msg?: string; transient?: boolean } };

export class Kernel {
  private child;
  private frames;

  constructor(readonly script: Script, readonly env: Record<string, string | undefined>) {
    const cwd = script.file.slice(0, script.file.lastIndexOf("/"));
    this.child = Bun.spawn(COMMAND, { cwd, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    this.frames = readFrames(this.child.stdout);
    this.logMessages();
  }

  fits(script: Script, env: Record<string, string | undefined>) {
    const alive = this.child.exitCode === null && this.child.signalCode === null;
    return alive && this.script.file === script.file && Bun.deepEquals(this.env, env);
  }

  async run(): Promise<Status> {
    const script = await Bun.file(this.script.file).text();
    this.child.stdin.write(JSON.stringify({ op: "run", id: "run", script }) + "\n");
    await this.child.stdin.flush();
    while (true) {
      const { value: frame, done } = await this.frames.next();
      if (done) return { ok: false, error: { msg: `basalt ended during the run, with code ${await this.child.exited}` } };
      if (frame.type === "status") return frame;
    }
  }

  async close() {
    this.child.kill("SIGTERM");
    this.child.stdin.end();
    const force = setTimeout(() => this.child.kill("SIGKILL"), KILL_AFTER);
    await this.child.exited;
    clearTimeout(force);
  }

  private async logMessages() {
    let rest = "";
    for await (const text of this.child.stderr.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + text).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) this.logMessage(line);
    }
    if (rest) this.logMessage(rest);
  }

  private logMessage(line: string) {
    const { name, commit } = this.script;
    const { level, ...message } = parseMessage(line);
    log(level, "basalt", { feed: name, commit, ...message });
  }
}

function parseMessage(line: string) {
  try {
    return { level: "warn", msg: line, ...JSON.parse(line) };
  } catch {
    return { level: "warn", msg: line };
  }
}
