import { $ } from "bun";
import { sha256, version } from "../basalt.json";

const names: Record<string, keyof typeof sha256> = { x64: "x86_64", arm64: "aarch64" };
const target = Bun.argv[2];
const arch = names[process.arch];
if (!target) throw new Error("usage: bun scripts/install-basalt.ts <path>");
if (!arch || process.platform !== "linux") throw new Error(`basalt is not pinned for ${process.platform} ${process.arch}`);

const url = `https://github.com/leonardomb1/basalt/releases/download/v${version}/basalt-${arch}-linux`;
const response = await fetch(url);
if (!response.ok) throw new Error(`${url} answered ${response.status}`);

const binary = await response.bytes();
const found = new Bun.CryptoHasher("sha256").update(binary).digest("hex");
if (found !== sha256[arch]) throw new Error(`basalt ${version} has sha256 ${found}, expected ${sha256[arch]}`);

await Bun.write(target, binary);
await $`chmod 755 ${target}`;
console.log(`basalt ${version} installed at ${target}`);
