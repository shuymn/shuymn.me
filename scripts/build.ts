import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build, runnerImport } from "vite";
import { renderHeaders } from "../src/core/site/headers.ts";
import type { renderSite as RenderSite } from "../src/render.ts";
import { loadSiteInputs } from "./site-inputs.ts";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const configFile = join(repoRoot, "vite.config.ts");
const CLIENT_SCRIPT = "src/client/main.ts";
const CLIENT_STYLE = "src/design/site.css";

type ManifestEntry = { readonly file: string; readonly css?: readonly string[] };

const { values } = parseArgs({
  options: {
    posts: { type: "string", default: join(repoRoot, "posts") },
    out: { type: "string", default: join(repoRoot, "dist") },
  },
});

const outDir = resolve(values.out);
const postsDir = resolve(values.posts);
if (outDir === resolve(repoRoot) || resolve(repoRoot).startsWith(`${outDir}${sep}`) || dirname(outDir) === outDir) {
  throw new Error(`Refusing to clean unsafe output directory ${outDir}`);
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .toSorted();
}

function manifestFile(manifest: Readonly<Record<string, ManifestEntry>>, key: string): string {
  const entry = manifest[key];
  if (!entry) throw new Error(`Vite manifest has no entry for ${key}`);
  return `/${entry.file}`;
}

await rm(outDir, { recursive: true, force: true });

await build({ configFile, root: repoRoot, logLevel: "warn", build: { outDir } });

const manifestPath = join(outDir, ".vite", "manifest.json");
const manifest: Record<string, ManifestEntry> = JSON.parse(await readFile(manifestPath, "utf8"));
await rm(join(outDir, ".vite"), { recursive: true, force: true });
const assets = { scripts: [manifestFile(manifest, CLIENT_SCRIPT)], styles: [manifestFile(manifest, CLIENT_STYLE)] };

const inputs = await loadSiteInputs({ repoRoot, postsDir });
const { module } = await runnerImport<{ renderSite: typeof RenderSite }>(join(repoRoot, "src/render.ts"), {
  configFile,
  root: repoRoot,
  logLevel: "warn",
});
const files = await module.renderSite({ ...inputs, assets });

for (const [path, body] of files) {
  const target = join(outDir, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, body);
}

await writeFile(join(outDir, "_headers"), renderHeaders(await listFiles(outDir)));

const emitted = await listFiles(outDir);
console.log(`Built ${emitted.length} files into ${relative(process.cwd(), outDir) || "."}`);
