import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { distDir, listFiles, readSourcePosts, repoRoot, signalProcessGroup, stopProcessGroup } from "./helpers.ts";
import { avatarAsset } from "./link-checks.ts";

const STARTUP_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;
const IMMUTABLE = "public, max-age=31536000, immutable";
const baseline: { slugs: string[] } = JSON.parse(
  readFileSync(join(repoRoot, "tests/fixtures/legacy-baseline.json"), "utf8"),
);

let pgid: number | undefined;
let exitReason: string | undefined;
let origin = "";
let log = "";
let scratch: string | undefined;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function onSignal(signal: NodeJS.Signals): void {
  if (pgid !== undefined) signalProcessGroup(pgid, "SIGKILL");
  process.kill(process.pid, signal);
}

async function waitUntilReady(): Promise<void> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exitReason !== undefined) throw new Error(`wrangler dev stopped early (${exitReason}):\n${log}`);
    try {
      const response = await fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(1_000) });
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error(`wrangler dev did not start within ${STARTUP_TIMEOUT_MS}ms:\n${log}`);
}

async function get(path: string): Promise<{ status: number; headers: Headers; body: string }> {
  const response = await fetch(`${origin}${path}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return { status: response.status, headers: response.headers, body: await response.text() };
}

describe("CLAIM-21 / CLAIM-17 Wrangler static assets contract", { timeout: 180_000 }, () => {
  before(async () => {
    scratch = await mkdtemp(join(tmpdir(), "shuymn-wrangler-"));
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
    const port = await freePort();
    origin = `http://127.0.0.1:${port}`;
    const child = spawn(
      process.execPath,
      [
        join(repoRoot, "node_modules/wrangler/bin/wrangler.js"),
        "dev",
        "--config",
        join(repoRoot, "wrangler.jsonc"),
        "--ip",
        "127.0.0.1",
        "--port",
        String(port),
        "--inspector-port",
        String(await freePort()),
        "--persist-to",
        join(scratch, "state"),
        "--show-interactive-dev-session=false",
        "--log-level",
        "warn",
      ],
      {
        cwd: repoRoot,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, XDG_CONFIG_HOME: scratch, WRANGLER_SEND_METRICS: "false", CI: "1" },
      },
    );
    pgid = child.pid;
    child.once("error", (error) => (exitReason ??= `error: ${error.message}`));
    child.once("exit", (code, signal) => (exitReason ??= `exit code ${code}, signal ${signal}`));
    child.stdout.on("data", (chunk: Buffer) => (log += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (log += chunk.toString()));
    await waitUntilReady();
  });

  after(async () => {
    try {
      if (pgid !== undefined) await stopProcessGroup(pgid, SHUTDOWN_TIMEOUT_MS);
    } finally {
      process.removeListener("SIGINT", onSignal);
      process.removeListener("SIGTERM", onSignal);
      if (scratch !== undefined) await rm(scratch, { recursive: true, force: true });
    }
  });

  it("serves all 23 legacy article URLs as 200 HTML and redirects their aliases on the first hop", async () => {
    assert.equal(baseline.slugs.length, 23);
    for (const slug of baseline.slugs) {
      const page = await get(`/posts/${slug}`);
      assert.equal(page.status, 200, slug);
      assert.match(page.headers.get("content-type") ?? "", /^text\/html/);
      assert.ok(page.body.includes(`<link rel="canonical" href="https://shuymn.me/posts/${slug}"/>`), slug);
      for (const alias of [`/posts/${slug}/`, `/posts/${slug}.html`]) {
        const redirect = await get(alias);
        assert.ok([301, 307, 308].includes(redirect.status), `${alias} -> ${redirect.status}`);
        assert.equal(redirect.headers.get("location"), `/posts/${slug}`);
      }
    }
  });

  it("serves every .md with Markdown MIME and a canonical Link", async () => {
    for (const slug of baseline.slugs) {
      const md = await get(`/posts/${slug}.md`);
      assert.equal(md.status, 200);
      assert.equal(md.headers.get("content-type"), "text/markdown; charset=utf-8");
      assert.equal(md.headers.get("link"), `<https://shuymn.me/posts/${slug}>; rel="canonical"`);
      assert.equal(md.headers.get("x-content-type-options"), "nosniff");
      assert.equal(md.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
      assert.equal(md.body, readFileSync(join(distDir, "posts", `${slug}.md`), "utf8"));
    }
  });

  it("serves llms.txt and robots.txt as UTF-8 plain text", async () => {
    for (const path of ["/llms.txt", "/robots.txt"]) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8", path);
    }
  });

  it("marks existing /assets files immutable", async () => {
    const assets = listFiles(distDir).filter((f) => f.startsWith("assets/"));
    const avatar = avatarAsset(distDir);
    assert.ok(assets.length >= 3);
    for (const file of assets) {
      const response = await get(`/${file}`);
      assert.equal(response.status, 200, file);
      assert.equal(response.headers.get("cache-control"), IMMUTABLE, file);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      if (file === avatar) assert.equal(response.headers.get("content-type"), "image/webp");
    }
  });

  it("serves existing /og images without immutable caching", async () => {
    const images = listFiles(distDir).filter((f) => f.startsWith("og/"));
    assert.ok(images.length >= 24);
    for (const file of images) {
      const response = await get(`/${file}`);
      assert.equal(response.status, 200, file);
      assert.equal(response.headers.get("content-type"), "image/png", file);
      assert.ok(!(response.headers.get("cache-control") ?? "").includes("immutable"), file);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    }
  });

  it("serves the root icons without immutable caching", async () => {
    for (const path of ["/favicon.ico", "/apple-touch-icon.png", "/icon-192.png"]) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("content-type") ?? "", /^image\//, path);
      assert.ok(!(response.headers.get("cache-control") ?? "").includes("immutable"), path);
    }
  });

  it("returns the 404 page without immutable caching, as HTML except under the .md rule", async () => {
    const notFound = readFileSync(join(distDir, "404.html"), "utf8");
    for (const path of [
      "/posts/missing.md",
      "/posts/missing/nested.md",
      "/en/posts/missing.md",
      "/missing.txt",
      "/og/missing.png",
      "/og/ja/missing-00000000.png",
      "/assets/missing.js",
      "/assets/avatar-00000000.webp",
      "/avatar.png",
      "/no/such/page",
      "/en",
    ]) {
      const response = await get(path);
      assert.equal(response.status, 404, path);
      const contentType = response.headers.get("content-type") ?? "";
      if (path === "/posts/missing.md") {
        assert.equal(contentType, "text/markdown; charset=utf-8", path);
        assert.equal(response.headers.get("link"), '<https://shuymn.me/posts/missing>; rel="canonical"', path);
      } else {
        assert.match(contentType, /^text\/html/, path);
        assert.equal(response.headers.get("link"), null, path);
      }
      assert.ok(!(response.headers.get("cache-control") ?? "").toLowerCase().includes("immutable"), path);
      assert.equal(response.body, notFound, path);
      assert.ok(response.body.includes('<meta name="robots" content="noindex, nofollow"/>'));
    }
  });

  it("returns 404 without a redirect for the retired list routes", async () => {
    for (const path of ["/writing", "/archive"]) {
      const response = await get(path);
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get("location"), null, path);
    }
  });

  it("redirects the legacy sitemap URLs to /sitemap.xml with 301", async () => {
    for (const path of ["/sitemap-index.xml", "/sitemap-0.xml"]) {
      const response = await get(path);
      assert.equal(response.status, 301, path);
      assert.equal(response.headers.get("location"), "/sitemap.xml");
    }
    assert.equal((await get("/sitemap.xml")).status, 200);
  });

  it("redirects the retired /articles and /notes lists to /posts with 301", async () => {
    for (const path of ["/articles", "/notes"]) {
      const response = await get(path);
      assert.equal(response.status, 301, path);
      assert.equal(response.headers.get("location"), "/posts", path);
    }
  });

  it("serves /posts and redirects its slashed alias on the first hop", async () => {
    const page = await get("/posts");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") ?? "", /^text\/html/);
    assert.ok(page.body.includes('<link rel="canonical" href="https://shuymn.me/posts"/>'));
    const redirect = await get("/posts/");
    assert.ok([301, 307, 308].includes(redirect.status), `/posts/ -> ${redirect.status}`);
    assert.equal(redirect.headers.get("location"), "/posts");
  });

  it("serves every current post and its Markdown", async () => {
    const posts = readSourcePosts();
    assert.ok(posts.length >= 26);
    for (const { slug } of posts) {
      const page = await get(`/posts/${slug}`);
      assert.equal(page.status, 200, slug);
      const md = await get(`/posts/${slug}.md`);
      assert.equal(md.status, 200, `${slug}.md`);
      assert.equal(md.headers.get("content-type"), "text/markdown; charset=utf-8", `${slug}.md`);
    }
  });

  it("serves the list pages and applies the global security headers", async () => {
    for (const path of ["/", "/posts", "/rss.xml", "/llms.txt", "/robots.txt"]) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    }
  });
});
