export const BIN = Bun.env.BASALT ?? "basalt";

export async function check(file: string) {
  const child = Bun.spawn([BIN, "check", file], { env: await environment(), stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error((err || out).trim());
}

export async function environment() {
  const env: Record<string, string | undefined> = { ...Bun.env, GITHUB_TOKEN: undefined };
  const dir = Bun.env.SECRETS_DIR;
  if (!dir) return env;
  for await (const name of new Bun.Glob("*").scan({ cwd: dir, onlyFiles: false })) {
    env[name] = (await Bun.file(`${dir}/${name}`).text()).trimEnd();
  }
  return env;
}
