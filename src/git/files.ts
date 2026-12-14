export async function unpack(archive: Uint8Array, dir: string) {
  const written: string[] = [];
  try {
    for (const [path, file] of await new Bun.Archive(archive).files()) {
      const [, ...inside] = path.split("/");
      if (inside.length === 0 || inside.includes("..")) throw new Error(`unexpected path in the archive: ${path}`);
      const target = `${dir}/${inside.join("/")}`;
      written.push(target);
      await Bun.write(target, file);
    }
    return written;
  } catch (e) {
    await remove(written);
    throw e;
  }
}

export async function remove(files: string[]) {
  for (const path of files) {
    const file = Bun.file(path);
    if (await file.exists()) await file.delete();
  }
}
