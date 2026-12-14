export async function fakeGithub() {
  const commits: { sha: string; tgz: Uint8Array }[] = [];
  const state = { down: false, downloads: 0, tokens: new Set<string | null>() };
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      if (state.down) return new Response("down", { status: 503 });
      state.tokens.add(req.headers.get("authorization"));
      const path = new URL(req.url).pathname.replace("/repos/org/feeds/", "");
      if (path === "commits") return Response.json(commits.toReversed().map((c) => ({ sha: c.sha })));
      const c = commits.find((c) => path === `tarball/${c.sha}`);
      if (!c) return new Response("no", { status: 404 });
      state.downloads++;
      return new Response(c.tgz);
    },
  });
  return {
    state,
    url: `http://localhost:${server.port}`,
    stop: () => server.stop(true),
    async commit(files: Record<string, string>) {
      const inTop = Object.fromEntries(Object.entries(files).map(([path, text]) => [`top/${path}`, text]));
      const tgz = await new Bun.Archive(inTop, { compress: "gzip" }).bytes();
      const sha = (commits.length + 1).toString(16).padStart(40, "a");
      commits.push({ sha, tgz });
      return sha;
    },
  };
}
