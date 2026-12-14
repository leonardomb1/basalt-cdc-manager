const API = Bun.env.FEEDS_API ?? "https://api.github.com";
const REPO = Bun.env.FEEDS_REPO ?? "";
const REF = encodeURIComponent(Bun.env.FEEDS_REF ?? "main");
if (!/^[\w.-]+\/[\w.-]+$/.test(REPO)) throw new Error("FEEDS_REPO must be owner/repo");

export async function recentCommits() {
  const response = await get(`commits?sha=${REF}&per_page=10`);
  const commits = (await response.json()) as { sha: string }[];
  return commits.map((commit) => commit.sha);
}

export async function download(commit: string) {
  const response = await get(`tarball/${commit}`);
  return response.bytes();
}

async function get(path: string) {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "basalt-cdc" };
  const token = await readToken();
  if (token) headers.authorization = `Bearer ${token}`;

  const response = await fetch(`${API}/repos/${REPO}/${path}`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${path}`);
  return response;
}

async function readToken() {
  const path = Bun.env.GITHUB_TOKEN_FILE;
  if (!path) return Bun.env.GITHUB_TOKEN;
  return (await Bun.file(path).text()).trim();
}
