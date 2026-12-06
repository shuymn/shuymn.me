import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Element, Root } from "hast";
import { fromHtml } from "hast-util-from-html";
import { select, selectAll } from "hast-util-select";

export const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
export const distDir = join(repoRoot, "dist");
export const postsDir = join(repoRoot, "posts");
export const SITE = "https://shuymn.me";

export function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .toSorted();
}

export function htmlFiles(dir = distDir): string[] {
  return listFiles(dir).filter((file) => file.endsWith(".html"));
}

export function urlPathForHtml(file: string): string {
  if (file === "index.html") return "/";
  return `/${file.slice(0, -".html".length)}`;
}

export function parseHtml(file: string, dir = distDir): Root {
  return fromHtml(readFileSync(join(dir, file), "utf8"));
}

export function attr(node: Element | undefined, name: string): string | undefined {
  const value = node?.properties[name];
  if (value === undefined || value === null || value === false) return undefined;
  return Array.isArray(value) ? value.join(" ") : String(value);
}

export function meta(tree: Root, key: string): string | undefined {
  return attr(select(`meta[property="${key}"], meta[name="${key}"]`, tree), "content");
}

export function linkHrefs(tree: Root, selector: string): string[] {
  return selectAll(selector, tree).map((node) => attr(node, "href") ?? "");
}

export type SourcePost = {
  readonly slug: string;
  readonly title: string;
  readonly notes: boolean;
  readonly raw: Buffer;
  readonly body: Buffer;
};

export function readSourcePosts(dir = postsDir): SourcePost[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .toSorted()
    .map((name) => {
      const raw = readFileSync(join(dir, name));
      const text = raw.toString("utf8");
      const close = raw.indexOf("\n---\n", 3);
      const frontmatter = text.slice(4, close);
      const title = /^title: "(.*)"$/m.exec(frontmatter)?.[1] ?? /^title: (.*)$/m.exec(frontmatter)?.[1] ?? "";
      return {
        slug: name.slice(0, -3),
        title: title.replaceAll('\\"', '"'),
        notes: /^section: notes$/m.test(frontmatter),
        raw,
        body: raw.subarray(close + "\n---\n".length),
      };
    });
}

export function newestFirst(posts: readonly SourcePost[]): SourcePost[] {
  return posts.toSorted((a, b) => (a.slug < b.slug ? 1 : a.slug > b.slug ? -1 : 0));
}

export function pngSize(bytes: Buffer): { width: number; height: number } {
  if (bytes.toString("latin1", 1, 4) !== "PNG") throw new Error("not a PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

// macOS kill() fails with EPERM when every member of the group is an unreaped zombie.
function isGroupGone(error: unknown): boolean {
  const code = errorCode(error);
  return code === "ESRCH" || (process.platform === "darwin" && code === "EPERM");
}

export function isProcessGroupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    if (isGroupGone(error)) return false;
    throw error;
  }
}

export function signalProcessGroup(pgid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pgid, signal);
  } catch (error) {
    if (!isGroupGone(error)) throw error;
  }
}

async function waitForGroupExit(pgid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (isProcessGroupAlive(pgid)) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return true;
}

export async function stopProcessGroup(pgid: number, graceMs: number, killMs = 5_000): Promise<void> {
  signalProcessGroup(pgid, "SIGTERM");
  if (await waitForGroupExit(pgid, graceMs)) return;
  signalProcessGroup(pgid, "SIGKILL");
  if (!(await waitForGroupExit(pgid, killMs))) throw new Error(`process group ${pgid} survived SIGKILL`);
}

export function runBuild(postsPath: string, outDir: string, timeoutMs = 120_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(repoRoot, "scripts/build.ts"), "--posts", postsPath, "--out", outDir], {
      cwd: repoRoot,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const pgid = child.pid;
    let output = "";
    let timedOut = false;
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    const timer = setTimeout(() => {
      timedOut = true;
      if (pgid === undefined) return;
      stopProcessGroup(pgid, 1_000).then(
        () => reject(new Error(`build timed out after ${timeoutMs}ms; process group ${pgid} stopped\n${output}`)),
        (error: unknown) => reject(new Error(`build timed out after ${timeoutMs}ms\n${output}`, { cause: error })),
      );
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code, signal) => {
      if (timedOut) return;
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`build exited with ${code ?? signal}\n${output}`));
    });
  });
}

export type Fixture = { readonly root: string; readonly posts: string; readonly out: string };

export async function buildFixture(name: string, files: Readonly<Record<string, string>>): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), `shuymn-${name}-`));
  const posts = join(root, "posts");
  const out = join(root, "dist");
  for (const [file, body] of Object.entries(files)) {
    await mkdir(dirname(join(posts, file)), { recursive: true });
    await writeFile(join(posts, file), body);
  }
  await runBuild(posts, out);
  return { root, posts, out };
}

export function parseHeaderRules(text: string): Map<string, string[]> {
  const rules = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const [index, line] of text.split("\n").entries()) {
    if (line === "") {
      current = undefined;
    } else if (/^\/\S*$/.test(line)) {
      if (rules.has(line)) throw new Error(`_headers line ${index + 1}: duplicate rule ${line}`);
      current = [];
      rules.set(line, current);
    } else if (current !== undefined && /^ {2}[A-Za-z-]+: \S/.test(line)) {
      current.push(line.trim());
    } else {
      throw new Error(`_headers line ${index + 1}: unexpected ${JSON.stringify(line)}`);
    }
  }
  for (const [path, headers] of rules) {
    if (headers.length === 0) throw new Error(`_headers rule ${path} has no headers`);
  }
  return rules;
}
