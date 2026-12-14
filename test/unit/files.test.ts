import { expect, test } from "bun:test";
import { remove, unpack } from "../../src/git/files";
import { tempDir } from "../support/temp";

test("unpacks without the top folder, and removes only what it wrote", async () => {
  const dir = tempDir();
  await Bun.write(`${dir}/mine.txt`, "keep");
  const archive = await new Bun.Archive({ "top/a.sql": "A", "top/lib/b.sql": "B" }, { compress: "gzip" }).bytes();
  const files = await unpack(archive, dir);
  expect(files.sort()).toEqual([`${dir}/a.sql`, `${dir}/lib/b.sql`]);
  expect(await Bun.file(`${dir}/lib/b.sql`).text()).toBe("B");
  await remove(files);
  expect(await Bun.file(`${dir}/a.sql`).exists()).toBe(false);
  expect(await Bun.file(`${dir}/mine.txt`).text()).toBe("keep");
});

test("refuses a broken archive", async () => {
  expect(unpack(new TextEncoder().encode("nope"), tempDir())).rejects.toThrow();
});
