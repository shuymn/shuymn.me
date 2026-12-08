import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { Server as NetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { PassThrough } from "node:stream";
import { createServer as createViteServer } from "vite";
import { createSiteConfig } from "../../scripts/vite-site.ts";
import { FileContentSource } from "../core/content/file-source.ts";
import type { EnrichedReviewSubmission } from "./format.ts";
import { REVIEW_CONFIG_ELEMENT_ID } from "./html.ts";
import { startReviewServer } from "./server.ts";
import { MAX_REQUEST_BODY_BYTES, type ReviewClientConfig } from "./types.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const tempDirs: string[] = [];

async function makeFixturePosts(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "shuymn-review-srv-"));
  tempDirs.push(dir);
  const postsDir = join(dir, "posts");
  await mkdir(postsDir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const full = join(postsDir, name);
    await mkdir(join(full, ".."), { recursive: true });
    await writeFile(full, content, "utf8");
  }
  return postsDir;
}

function rawHttpRequest(options: {
  readonly port: number;
  readonly method: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | readonly string[];
}): Promise<{
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: options.port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    if (Array.isArray(options.body)) {
      for (const chunk of options.body) {
        req.write(chunk);
      }
      req.end();
    } else if (typeof options.body === "string") {
      req.end(options.body);
    } else {
      req.end();
    }
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function extractConfig(html: string): ReviewClientConfig {
  const marker = `<script type="application/json" id="${REVIEW_CONFIG_ELEMENT_ID}">`;
  const start = html.indexOf(marker);
  assert.ok(start !== -1, "expected review config script in HTML");
  const end = html.indexOf("</script>", start + marker.length);
  assert.ok(end !== -1, "expected closing script tag");
  const parsed: unknown = JSON.parse(html.slice(start + marker.length, end));
  assert.ok(isRecord(parsed));
  assert.equal(typeof parsed["sessionId"], "string");
  assert.equal(typeof parsed["sessionToken"], "string");
  assert.equal(typeof parsed["pagePath"], "string");
  assert.equal(typeof parsed["pageTitle"], "string");
  assert.equal(typeof parsed["pageVersion"], "string");
  assert.equal(typeof parsed["targetPath"], "string");
  const sourcePath = typeof parsed["sourcePath"] === "string" ? parsed["sourcePath"] : undefined;
  return {
    sessionId: String(parsed["sessionId"]),
    sessionToken: String(parsed["sessionToken"]),
    pagePath: String(parsed["pagePath"]),
    pageTitle: String(parsed["pageTitle"]),
    pageVersion: String(parsed["pageVersion"]),
    targetPath: String(parsed["targetPath"]),
    ...(sourcePath !== undefined ? { sourcePath } : {}),
  };
}

const VALID_POST = [
  "---",
  'title: "Alpha Post"',
  "---",
  "",
  "First line of alpha post.",
  "Second line of alpha post.",
  "",
].join("\n");

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("CLAIM-R06 review server security, validation, snapshots, and settlement", () => {
  it("enforces Host, framing headers, overlay HTML-only injection, auth, 413 chunked cap, and 400 validation", async () => {
    const postsDir = await makeFixturePosts({ "2026-01-01-alpha.md": VALID_POST });
    const stderr = new PassThrough();
    let submitted: EnrichedReviewSubmission | undefined;
    const server = await startReviewServer({
      repoRoot,
      postsDir,
      targetPath: "/posts/2026-01-01-alpha",
      stderr,
      onSubmit(sub) {
        submitted = sub;
      },
    });

    try {
      assert.ok(server.url.startsWith("http://127.0.0.1:"));

      // Mismatched Host rejected on GET and POST
      const badHostGet = await rawHttpRequest({
        port: server.port,
        method: "GET",
        path: "/posts/2026-01-01-alpha",
        headers: { Host: `evil.example:${server.port}` },
      });
      assert.equal(badHostGet.status, 403);

      const badHostPost = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/cancel",
        headers: {
          Host: `evil.example:${server.port}`,
          Origin: server.origin,
          "X-Review-Token": server.sessionToken,
        },
        body: "{}",
      });
      assert.equal(badHostPost.status, 403);

      // HTML GET has security headers + review overlay and no CORS header
      const htmlRes = await rawHttpRequest({
        port: server.port,
        method: "GET",
        path: "/posts/2026-01-01-alpha",
      });
      assert.equal(htmlRes.status, 200);
      assert.equal(htmlRes.headers["x-frame-options"], "DENY");
      assert.equal(htmlRes.headers["content-security-policy"], "frame-ancestors 'none'");
      assert.equal(htmlRes.headers["cache-control"], "no-store");
      assert.equal(htmlRes.headers["access-control-allow-origin"], undefined);
      const config = extractConfig(htmlRes.body);
      assert.equal(config.sessionToken, server.sessionToken);
      assert.equal(config.pagePath, "/posts/2026-01-01-alpha");

      // .md and .xml are NOT injected with review overlay
      const mdRes = await rawHttpRequest({
        port: server.port,
        method: "GET",
        path: "/posts/2026-01-01-alpha.md",
      });
      assert.equal(mdRes.status, 200);
      assert.ok(!mdRes.body.includes(REVIEW_CONFIG_ELEMENT_ID));

      const xmlRes = await rawHttpRequest({
        port: server.port,
        method: "GET",
        path: "/rss.xml",
      });
      assert.equal(xmlRes.status, 200);
      assert.ok(!xmlRes.body.includes(REVIEW_CONFIG_ELEMENT_ID));

      // Non-POST on review API returns 405
      const getSubmit = await rawHttpRequest({ port: server.port, method: "GET", path: "/__review/submit" });
      assert.equal(getSubmit.status, 405);
      const getCancel = await rawHttpRequest({ port: server.port, method: "GET", path: "/__review/cancel" });
      assert.equal(getCancel.status, 405);

      // Auth checks on both /__review/submit and /__review/cancel
      for (const endpoint of ["/__review/submit", "/__review/cancel"]) {
        // Missing token
        assert.equal(
          (
            await rawHttpRequest({
              port: server.port,
              method: "POST",
              path: endpoint,
              headers: { Origin: server.origin },
              body: "{}",
            })
          ).status,
          403,
        );
        // Wrong-length token
        assert.equal(
          (
            await rawHttpRequest({
              port: server.port,
              method: "POST",
              path: endpoint,
              headers: { Origin: server.origin, "X-Review-Token": "short" },
              body: "{}",
            })
          ).status,
          403,
        );
        // Same-length wrong token
        const wrongSameLen = `${server.sessionToken[0] === "a" ? "b" : "a"}${server.sessionToken.slice(1)}`;
        assert.equal(
          (
            await rawHttpRequest({
              port: server.port,
              method: "POST",
              path: endpoint,
              headers: { Origin: server.origin, "X-Review-Token": wrongSameLen },
              body: "{}",
            })
          ).status,
          403,
        );
        // Missing Origin
        assert.equal(
          (
            await rawHttpRequest({
              port: server.port,
              method: "POST",
              path: endpoint,
              headers: { "X-Review-Token": server.sessionToken },
              body: "{}",
            })
          ).status,
          403,
        );
        // Mismatched Origin
        assert.equal(
          (
            await rawHttpRequest({
              port: server.port,
              method: "POST",
              path: endpoint,
              headers: { Origin: "http://evil.example", "X-Review-Token": server.sessionToken },
              body: "{}",
            })
          ).status,
          403,
        );
        // Non same-origin Sec-Fetch-Site
        assert.equal(
          (
            await rawHttpRequest({
              port: server.port,
              method: "POST",
              path: endpoint,
              headers: {
                Origin: server.origin,
                "X-Review-Token": server.sessionToken,
                "Sec-Fetch-Site": "cross-site",
              },
              body: "{}",
            })
          ).status,
          403,
        );
      }

      // 413 on explicit Content-Length > 256 KiB
      const oversizedPayload = "x".repeat(MAX_REQUEST_BODY_BYTES + 16);
      const tooBigContentLength = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/submit",
        headers: {
          Origin: server.origin,
          "X-Review-Token": server.sessionToken,
          "Content-Length": String(Buffer.byteLength(oversizedPayload)),
        },
        body: oversizedPayload,
      });
      assert.equal(tooBigContentLength.status, 413);

      // 413 on oversized chunked streaming body (no Content-Length)
      const chunk = "a".repeat(64 * 1024);
      const tooBigRes = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/submit",
        headers: {
          Origin: server.origin,
          "X-Review-Token": server.sessionToken,
          "Transfer-Encoding": "chunked",
        },
        body: [chunk, chunk, chunk, chunk, "b".repeat(1024)],
      });
      assert.equal(tooBigRes.status, 413);
      assert.ok(MAX_REQUEST_BODY_BYTES === 256 * 1024);

      // Non-GET requests to content routes do NOT inject the review overlay
      const postPage = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/posts/2026-01-01-alpha",
        body: "",
      });
      assert.ok(!postPage.body.includes(REVIEW_CONFIG_ELEMENT_ID));

      // 400 on invalid JSON
      const badJson = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/submit",
        headers: { Origin: server.origin, "X-Review-Token": server.sessionToken },
        body: "{not json",
      });
      assert.equal(badJson.status, 400);

      // 400 on schema error (empty submit)
      const emptySubmit = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/submit",
        headers: { Origin: server.origin, "X-Review-Token": server.sessionToken },
        body: JSON.stringify({
          action: "submit",
          generalComment: "",
          pages: [
            {
              pagePath: config.pagePath,
              pageTitle: config.pageTitle,
              pageVersion: config.pageVersion,
              comments: [],
            },
          ],
        }),
      });
      assert.equal(emptySubmit.status, 400);
      assert.equal(submitted, undefined);
    } finally {
      await server.close();
    }
  });

  it("keeps immutable pageVersion snapshots across edits and recovers from onSubmit failure", async () => {
    const postsDir = await makeFixturePosts({ "2026-01-01-alpha.md": VALID_POST });
    let failNext = true;
    const received: EnrichedReviewSubmission[] = [];
    const server = await startReviewServer({
      repoRoot,
      postsDir,
      targetPath: "/posts/2026-01-01-alpha",
      stderr: new PassThrough(),
      onSubmit(sub) {
        if (failNext) {
          failNext = false;
          throw new Error("Simulated disk write failure");
        }
        received.push(sub);
      },
    });

    try {
      const resV1 = await rawHttpRequest({ port: server.port, method: "GET", path: "/posts/2026-01-01-alpha" });
      const cfgV1 = extractConfig(resV1.body);

      // Edit file on disk so v2 has different line numbers
      const edited = [
        "---",
        'title: "Alpha Post"',
        "---",
        "",
        "Inserted preamble line 1.",
        "Inserted preamble line 2.",
        "First line of alpha post.",
        "Second line of alpha post.",
        "",
      ].join("\n");
      await writeFile(join(postsDir, "2026-01-01-alpha.md"), edited, "utf8");

      const resV2 = await rawHttpRequest({ port: server.port, method: "GET", path: "/posts/2026-01-01-alpha" });
      const cfgV2 = extractConfig(resV2.body);
      assert.notEqual(cfgV1.pageVersion, cfgV2.pageVersion);

      const payload = JSON.stringify({
        action: "submit",
        generalComment: "",
        pages: [
          {
            pagePath: "/posts/2026-01-01-alpha",
            pageTitle: "Alpha Post",
            pageVersion: cfgV2.pageVersion,
            comments: [
              {
                id: "c1",
                quote: { exact: "First line of alpha post.", prefix: "", suffix: "" },
                range: { startOffset: 0, endOffset: 25 },
                quoteAmbiguous: false,
                comment: "Reviewed on v1",
                pageVersion: cfgV1.pageVersion,
              },
            ],
          },
        ],
      });

      // First submit fails in onSubmit -> returns 500 and resets settling -> open
      const failRes = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/submit",
        headers: { Origin: server.origin, "X-Review-Token": server.sessionToken },
        body: payload,
      });
      assert.equal(failRes.status, 500);
      assert.equal(received.length, 0);

      // Retry succeeds with 200 and resolves v1 line number (line 5, not line 7!)
      const okRes = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/submit",
        headers: { Origin: server.origin, "X-Review-Token": server.sessionToken },
        body: payload,
      });
      assert.equal(okRes.status, 200);
      const outcome = await server.done;
      assert.deepEqual(outcome, { status: "submitted", action: "submit" });
      assert.equal(received.length, 1);
      assert.deepEqual(received[0]?.pages[0]?.comments[0]?.sourceLines, { startLine: 5, endLine: 5 });
    } finally {
      await server.close();
    }
  });

  it("allows only one winner under concurrent POST /__review/submit (200 + 409)", async () => {
    const postsDir = await makeFixturePosts({ "2026-01-01-alpha.md": VALID_POST });
    let submitCount = 0;
    const server = await startReviewServer({
      repoRoot,
      postsDir,
      targetPath: "/posts/2026-01-01-alpha",
      stderr: new PassThrough(),
      async onSubmit() {
        submitCount++;
        await new Promise((r) => setTimeout(r, 80));
      },
    });

    try {
      const htmlRes = await rawHttpRequest({ port: server.port, method: "GET", path: "/posts/2026-01-01-alpha" });
      const cfg = extractConfig(htmlRes.body);
      const body = JSON.stringify({
        action: "approve",
        generalComment: "",
        pages: [{ pagePath: cfg.pagePath, pageTitle: cfg.pageTitle, pageVersion: cfg.pageVersion, comments: [] }],
      });
      const headers = { Origin: server.origin, "X-Review-Token": server.sessionToken };
      const [r1, r2] = await Promise.all([
        rawHttpRequest({ port: server.port, method: "POST", path: "/__review/submit", headers, body }),
        rawHttpRequest({ port: server.port, method: "POST", path: "/__review/submit", headers, body }),
      ]);
      assert.deepEqual(
        [r1.status, r2.status].toSorted((a, b) => a - b),
        [200, 409],
      );
      assert.equal(submitCount, 1);
      await server.done;
    } finally {
      await server.close();
    }
  });

  it("ignores signal/timeout cancellation once submit settlement is in flight", async () => {
    const postsDir = await makeFixturePosts({ "2026-01-01-alpha.md": VALID_POST });
    let releaseSubmit!: () => void;
    let enteredSubmit!: () => void;
    const submitEntered = new Promise<void>((r) => {
      enteredSubmit = r;
    });
    const server = await startReviewServer({
      repoRoot,
      postsDir,
      targetPath: "/posts/2026-01-01-alpha",
      stderr: new PassThrough(),
      async onSubmit() {
        enteredSubmit();
        await new Promise<void>((r) => {
          releaseSubmit = r;
        });
      },
    });

    try {
      const htmlRes = await rawHttpRequest({ port: server.port, method: "GET", path: "/posts/2026-01-01-alpha" });
      const cfg = extractConfig(htmlRes.body);
      const submitPromise = rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/submit",
        headers: { Origin: server.origin, "X-Review-Token": server.sessionToken },
        body: JSON.stringify({
          action: "approve",
          generalComment: "",
          pages: [{ pagePath: cfg.pagePath, pageTitle: cfg.pageTitle, pageVersion: cfg.pageVersion, comments: [] }],
        }),
      });

      await submitEntered;
      // Incoming SIGINT/SIGTERM/timeout while settling must not abort in-flight output
      assert.equal(await server.cancel("sigint"), false);
      assert.equal(await server.cancel("sigterm"), false);
      assert.equal(await server.cancel("timeout"), false);

      releaseSubmit();
      const res = await submitPromise;
      assert.equal(res.status, 200);
      assert.deepEqual(await server.done, { status: "submitted", action: "approve" });
    } finally {
      await server.close();
    }
  });

  it("binds only one listener strictly on 127.0.0.1 (no Vite secondary wildcard WS listener)", async () => {
    const postsDir = await makeFixturePosts({ "2026-01-01-alpha.md": VALID_POST });
    const spy = mock.method(NetServer.prototype, "listen");
    const server = await startReviewServer({
      repoRoot,
      postsDir,
      targetPath: "/posts/2026-01-01-alpha",
      stderr: new PassThrough(),
      onSubmit() {},
    });
    try {
      const listenCalls = spy.mock.calls;
      assert.equal(listenCalls.length, 1, `expected exactly 1 net.Server.listen call, got ${listenCalls.length}`);
      const firstCall: readonly unknown[] = listenCalls[0]?.arguments ?? [];
      const firstArg = firstCall[0];
      const hostArg = isRecord(firstArg) ? firstArg["host"] : firstCall[1];
      assert.equal(hostArg, "127.0.0.1");
    } finally {
      spy.mock.restore();
      await server.close();
    }
  });

  it("captures rawFile from the same read that rendered HTML (no GET-time TOCTOU re-read)", async () => {
    const postsDir = await makeFixturePosts({ "2026-01-01-alpha.md": VALID_POST });
    const received: EnrichedReviewSubmission[] = [];
    const postFile = join(postsDir, "2026-01-01-alpha.md");
    let mutated = false;
    const loadSpy = mock.method(FileContentSource.prototype, "load", async function (this: FileContentSource) {
      loadSpy.mock.restore();
      const snap = await this.load();
      mutated = true;
      // Overwrite file immediately after load() finishes, before renderSite/transformHtml completes
      await writeFile(
        postFile,
        [
          "---",
          'title: "Alpha Post"',
          "---",
          "",
          "Shifted line 1.",
          "Shifted line 2.",
          "First line of alpha post.",
          "Second line of alpha post.",
          "",
        ].join("\n"),
        "utf8",
      );
      return snap;
    });

    const server = await startReviewServer({
      repoRoot,
      postsDir,
      targetPath: "/posts/2026-01-01-alpha",
      stderr: new PassThrough(),
      onSubmit(sub) {
        received.push(sub);
      },
    });
    try {
      const res = await rawHttpRequest({ port: server.port, method: "GET", path: "/posts/2026-01-01-alpha" });
      assert.equal(res.status, 200);
      assert.equal(mutated, true);
      const cfg = extractConfig(res.body);

      const submitRes = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/submit",
        headers: { Origin: server.origin, "X-Review-Token": server.sessionToken },
        body: JSON.stringify({
          action: "submit",
          generalComment: "",
          pages: [
            {
              pagePath: "/posts/2026-01-01-alpha",
              pageTitle: "Alpha Post",
              pageVersion: cfg.pageVersion,
              comments: [
                {
                  id: "c-toctou",
                  quote: { exact: "First line of alpha post.", prefix: "", suffix: " Second line of alpha post." },
                  range: { startOffset: 0, endOffset: 25 },
                  quoteAmbiguous: false,
                  comment: "Must map to rendered v1 line 5, not post-edit line 7",
                  pageVersion: cfg.pageVersion,
                },
              ],
            },
          ],
        }),
      });
      assert.equal(submitRes.status, 200);
      await server.done;
      assert.deepEqual(received[0]?.pages[0]?.comments[0]?.sourceLines, { startLine: 5, endLine: 5 });
    } finally {
      loadSpy.mock.restore();
      await server.close();
    }
  });

  it("renders a cancellable 500 HTML error page when a post fails to render and allows Cancel from its token", async () => {
    const postsDir = await makeFixturePosts({
      "2026-01-01-broken.md": "---\ntitle: Broken\n---\n\n<div>raw html forbidden</div>\n",
    });
    const server = await startReviewServer({
      repoRoot,
      postsDir,
      targetPath: "/",
      stderr: new PassThrough(),
      onSubmit() {},
    });
    try {
      const getRes = await rawHttpRequest({ port: server.port, method: "GET", path: "/" });
      assert.equal(getRes.status, 500);
      assert.equal(getRes.headers["content-type"], "text/html; charset=utf-8");
      assert.equal(getRes.headers["x-frame-options"], "DENY");
      assert.equal(getRes.headers["content-security-policy"], "frame-ancestors 'none'");
      assert.equal(getRes.headers["cache-control"], "no-store");
      assert.match(getRes.body, /キャンセル/);
      // Extract session token directly from the 500 HTML response (never from server handle)
      const errorConfig = extractConfig(getRes.body);

      const cancelRes = await rawHttpRequest({
        port: server.port,
        method: "POST",
        path: "/__review/cancel",
        headers: { Origin: server.origin, "X-Review-Token": errorConfig.sessionToken },
        body: "{}",
      });
      assert.equal(cancelRes.status, 200);
      assert.deepEqual(await server.done, { status: "cancelled", reason: "browser" });
    } finally {
      await server.close();
    }
  });

  it("keeps normal dev server completely isolated from review overlay and endpoints", async () => {
    const postsDir = await makeFixturePosts({ "2026-01-01-alpha.md": VALID_POST });
    const vite = await createViteServer({
      ...createSiteConfig({
        repoRoot,
        postsDir,
        clearScreen: false,
        server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false },
      }),
      configFile: false,
      logLevel: "silent",
    });
    try {
      await vite.listen();
      const addr = vite.httpServer?.address();
      assert.ok(addr && typeof addr === "object");
      const htmlRes = await rawHttpRequest({ port: addr.port, method: "GET", path: "/posts/2026-01-01-alpha" });
      assert.equal(htmlRes.status, 200);
      assert.ok(!htmlRes.body.includes(REVIEW_CONFIG_ELEMENT_ID));
      assert.ok(!htmlRes.body.includes("/src/review/client/"));

      const submitRes = await rawHttpRequest({ port: addr.port, method: "POST", path: "/__review/submit", body: "{}" });
      assert.equal(submitRes.status, 404);
      const cancelRes = await rawHttpRequest({ port: addr.port, method: "POST", path: "/__review/cancel", body: "{}" });
      assert.equal(cancelRes.status, 404);
    } finally {
      await vite.close();
    }
  });
});
