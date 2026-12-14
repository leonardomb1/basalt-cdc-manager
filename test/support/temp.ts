import { remove } from "../../src/git/files";

export const tempDir = () => `${Bun.env.TMPDIR ?? "/tmp"}/cdc-test-${Bun.randomUUIDv7()}`;

export async function empty(dir: string) {
  const paths = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: dir, dot: true }));
  await remove(paths.map((path) => `${dir}/${path}`));
}
