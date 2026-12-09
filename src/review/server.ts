import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { createServer as createViteServer, type Logger } from "vite";
import { createSiteConfig } from "../../scripts/vite-site.ts";
import { serializeScriptJson } from "../core/site/jsonld.ts";
import { tokensCss } from "../design/css.ts";
import { type EnrichedReviewSubmission, resolveSubmissionEnrichments } from "./format.ts";
import { REVIEW_CONFIG_ELEMENT_ID, injectReviewOverlay } from "./html.ts";
import { MAX_PAGE_TITLE_LENGTH, MAX_REVIEW_BODY_BYTES, clampTextSafe } from "./limits.ts";
import { findPostForRoute } from "./target.ts";
import { type PageSnapshot, type ReviewAction, safeParseReviewSubmission } from "./types.ts";

export type CancelReason = "browser" | "sigint" | "sigterm" | "timeout";

export type ReviewServerResult =
  | { readonly status: "submitted"; readonly action: ReviewAction }
  | { readonly status: "cancelled"; readonly reason: CancelReason };

export type ReviewServerOptions = {
  readonly repoRoot: string;
  readonly postsDir?: string;
  readonly port?: number;
  readonly targetPath?: string;
  readonly stderr?: Writable;
  readonly onSubmit: (submission: EnrichedReviewSubmission) => Promise<void> | void;
  readonly onCancel?: (reason: CancelReason) => Promise<void> | void;
};

export type ReviewServerHandle = {
  readonly url: string;
  readonly origin: string;
  readonly port: number;
  readonly sessionId: string;
  readonly sessionToken: string;
  readonly done: Promise<ReviewServerResult>;
  readonly cancel: (reason: CancelReason) => Promise<boolean>;
  readonly close: () => Promise<void>;
};

type SessionState = "open" | "settling" | "settled" | "cancelled";

function createStderrLogger(stderr: Writable): Logger {
  const warned = new Set<string>();
  const loggedErrors = new WeakSet<object>();
  const logger: Logger = {
    hasWarned: false,
    info() {},
    warn(msg) {
      logger.hasWarned = true;
      stderr.write(`${msg}\n`);
    },
    warnOnce(msg) {
      if (warned.has(msg)) return;
      warned.add(msg);
      logger.hasWarned = true;
      stderr.write(`${msg}\n`);
    },
    error(msg, options) {
      if (options?.error) loggedErrors.add(options.error);
      stderr.write(`${msg}\n`);
    },
    clearScreen() {},
    hasErrorLogged(error) {
      return loggedErrors.has(error);
    },
  };
  return logger;
}

function tokensEqual(provided: string | string[] | undefined, expected: string): boolean {
  if (typeof provided !== "string") return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.byteLength !== b.byteLength) return false;
  return timingSafeEqual(a, b);
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: Readonly<Record<string, unknown>>,
  options?: { readonly close?: boolean; readonly allow?: string },
): void {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (options?.allow) res.setHeader("Allow", options.allow);
  if (options?.close) res.setHeader("Connection", "close");
  res.end(payload);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderCancelErrorPage(options: {
  readonly message: string;
  readonly sessionId: string;
  readonly sessionToken: string;
  readonly pagePath: string;
  readonly targetPath: string;
}): string {
  const configJson = serializeScriptJson({
    sessionId: options.sessionId,
    sessionToken: options.sessionToken,
    pagePath: options.pagePath,
    pageTitle: "Render Error",
    pageVersion: "render-error",
    targetPath: options.targetPath,
  });
  return [
    "<!doctype html>",
    '<html lang="ja">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    "<title>Preview Render Error</title>",
    "<style>",
    tokensCss(),
    "body{margin:0;background:var(--bg-page);color:var(--text-primary);font-family:var(--font-sans);font-size:var(--text-base);line-height:var(--leading-body)}",
    ".err-bar{block-size:var(--signal-bar-height);background:var(--signal-bar)}",
    ".err-main{max-inline-size:var(--layout-content);margin:var(--space-12) auto;padding:0 var(--layout-gutter)}",
    "h1{font-size:var(--text-xl);line-height:var(--leading-tight);margin:0 0 var(--space-4)}",
    "pre{padding:var(--space-4);border-radius:var(--radius-md);overflow-x:auto;background:var(--bg-code);border:1px solid var(--border-subtle);font-family:var(--font-mono);font-size:var(--text-sm);line-height:var(--leading-code)}",
    "button{padding:var(--space-2) var(--space-4);border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--bg-page);color:var(--text-primary);font:inherit;font-size:var(--text-sm);font-weight:600;cursor:pointer}",
    "button:hover:not(:disabled){background:var(--bg-subtle)}",
    "</style>",
    "</head>",
    "<body>",
    '<div class="err-bar" aria-hidden="true"></div>',
    '<main class="err-main">',
    "<h1>プレビューの描画エラー</h1>",
    `<pre>${escapeHtml(options.message)}</pre>`,
    '<p><button type="button" id="rv-error-cancel">キャンセル</button></p>',
    '<p id="rv-error-status" role="status"></p>',
    "</main>",
    `<script type="application/json" id="${REVIEW_CONFIG_ELEMENT_ID}">${configJson}</script>`,
    "<script>",
    `const btn=document.getElementById("rv-error-cancel");const status=document.getElementById("rv-error-status");const cfg=JSON.parse(document.getElementById("${REVIEW_CONFIG_ELEMENT_ID}").textContent);btn.addEventListener("click",async()=>{btn.disabled=true;try{const r=await fetch("/__review/cancel",{method:"POST",headers:{"Content-Type":"application/json","X-Review-Token":cfg.sessionToken},body:"{}"});status.textContent=r.ok?"レビューをキャンセルしました。このタブを閉じてください。":"キャンセルに失敗しました (HTTP "+r.status+")";if(!r.ok)btn.disabled=false;}catch(e){status.textContent="通信エラー: "+String(e);btn.disabled=false;}});`,
    "</script>",
    "</body>",
    "</html>",
  ].join("\n");
}

function extractHtmlTitle(html: string): string {
  const match = /<title>([^<]*)<\/title>/i.exec(html);
  const raw = match?.[1]?.trim() ?? "";
  return raw
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
}

type BodyReadResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly status: 400 | 413; readonly error: string };

function readRequestBody(req: IncomingMessage, maxBytes: number): Promise<BodyReadResult> {
  const contentLengthHeader = req.headers["content-length"];
  if (contentLengthHeader !== undefined) {
    const raw = Array.isArray(contentLengthHeader) ? contentLengthHeader[0] : contentLengthHeader;
    if (raw === undefined || !/^\d+$/.test(raw.trim())) {
      return Promise.resolve({ ok: false, status: 400, error: "Invalid Content-Length header" });
    }
    if (Number(raw) > maxBytes) {
      req.resume();
      return Promise.resolve({ ok: false, status: 413, error: `Request body exceeds ${maxBytes} bytes` });
    }
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const finish = (result: BodyReadResult) => {
      if (settled) return;
      settled = true;
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("error", onError);
      req.removeListener("aborted", onAborted);
      resolve(result);
    };

    const onData = (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        req.pause();
        finish({ ok: false, status: 413, error: `Request body exceeds ${maxBytes} bytes` });
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      finish({ ok: true, text: Buffer.concat(chunks).toString("utf8") });
    };

    const onError = () => {
      finish({ ok: false, status: 400, error: "Request stream error" });
    };

    const onAborted = () => {
      finish({ ok: false, status: 400, error: "Request aborted" });
    };

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("aborted", onAborted);
  });
}

async function waitForResponseDrain(res: ServerResponse, graceMs = 250): Promise<void> {
  if (!res.writableFinished) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, graceMs);
      res.once("finish", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  const socket = res.socket;
  if (socket && !socket.destroyed && !socket.closed) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, graceMs);
      socket.once("close", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

export async function startReviewServer(options: ReviewServerOptions): Promise<ReviewServerHandle> {
  const postsDir = options.postsDir ?? join(options.repoRoot, "posts");
  const targetPath = options.targetPath ?? "/";
  const stderr = options.stderr ?? process.stderr;
  const sessionId = randomBytes(16).toString("hex");
  const sessionToken = randomBytes(32).toString("hex");
  const snapshots = new Map<string, PageSnapshot>();

  const vite = await createViteServer({
    ...createSiteConfig({
      repoRoot: options.repoRoot,
      postsDir,
      includeViteClient: false,
      clearScreen: false,
      customLogger: createStderrLogger(stderr),
      server: {
        middlewareMode: true,
        cors: false,
        allowedHosts: [],
        hmr: false,
        ws: false,
      },
      transformHtml(html, ctx) {
        ctx.res.setHeader("X-Frame-Options", "DENY");
        ctx.res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
        ctx.res.setHeader("Cache-Control", "no-store");

        const post = ctx.status === 200 ? findPostForRoute(ctx.pathname, ctx.snapshot) : undefined;
        let rawFile: string | undefined;
        let sourcePath: string | undefined;
        if (post) {
          const defaultSourcePath = post.locale === "en" ? `posts/en/${post.slug}.md` : `posts/${post.slug}.md`;
          sourcePath =
            post.repoPath !== undefined && !post.repoPath.startsWith("..") ? post.repoPath : defaultSourcePath;
          rawFile = ctx.rawPosts.get(`${post.locale}/${post.slug}`);
        }
        const pageTitle = clampTextSafe(post?.title ?? extractHtmlTitle(html), MAX_PAGE_TITLE_LENGTH);
        const pageVersion = createHash("sha256")
          .update(JSON.stringify({ pagePath: ctx.pathname, content: rawFile ?? html }))
          .digest("hex")
          .slice(0, 32);

        if (!snapshots.has(pageVersion)) {
          snapshots.set(pageVersion, {
            pagePath: ctx.pathname,
            pageTitle,
            ...(sourcePath !== undefined ? { sourcePath } : {}),
            ...(rawFile !== undefined ? { rawFile } : {}),
          });
        }

        return injectReviewOverlay(html, {
          sessionId,
          sessionToken,
          pagePath: ctx.pathname,
          pageTitle,
          pageVersion,
          ...(sourcePath !== undefined ? { sourcePath } : {}),
          targetPath,
        });
      },
      onRenderError(error, req, res) {
        const message = error instanceof Error ? error.message : String(error);
        stderr.write(`Review render error: ${message}\n`);
        res.statusCode = 500;
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
        res.setHeader("Cache-Control", "no-store");
        if (req.method === "GET") {
          const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(
            renderCancelErrorPage({
              message,
              sessionId,
              sessionToken,
              pagePath: pathname,
              targetPath,
            }),
          );
          return true;
        }
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end(`Render error: ${message}\n`);
        return true;
      },
    }),
    configFile: false,
  });

  let state: SessionState = "open";
  let resolveDone!: (result: ReviewServerResult) => void;
  let doneSettled = false;
  const done = new Promise<ReviewServerResult>((resolve) => {
    resolveDone = (result) => {
      if (doneSettled) return;
      doneSettled = true;
      resolve(result);
    };
  });

  let expectedHost = "";
  let expectedOrigin = "";
  let closePromise: Promise<void> | undefined;

  const httpServer = createHttpServer((req, res) => {
    void handleRequest(req, res);
  });

  async function close(): Promise<void> {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      await new Promise<void>((resolve) => {
        if (!httpServer.listening) {
          resolve();
          return;
        }
        const deadline = setTimeout(() => {
          httpServer.closeAllConnections();
          resolve();
        }, 1_000);
        httpServer.close(() => {
          clearTimeout(deadline);
          resolve();
        });
        httpServer.closeIdleConnections();
      });
      await vite.close();
    })();
    return closePromise;
  }

  function validateApiAuth(req: IncomingMessage): string | undefined {
    if (!tokensEqual(req.headers["x-review-token"], sessionToken)) {
      return "Invalid review token";
    }
    if (req.headers.origin !== expectedOrigin) {
      return "Forbidden origin";
    }
    const secFetchSite = req.headers["sec-fetch-site"];
    if (secFetchSite !== undefined && secFetchSite !== "same-origin") {
      return "Forbidden Sec-Fetch-Site";
    }
    return undefined;
  }

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.headers.host !== expectedHost) {
      sendJson(res, 403, { error: "Forbidden host" }, { close: true });
      return;
    }

    let pathname: string;
    try {
      pathname = new URL(req.url ?? "/", expectedOrigin).pathname;
    } catch {
      sendJson(res, 400, { error: "Invalid request URL" }, { close: true });
      return;
    }

    if (pathname === "/__review/submit" || pathname === "/__review/cancel") {
      if (req.method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed" }, { close: true, allow: "POST" });
        return;
      }

      const authError = validateApiAuth(req);
      if (authError) {
        sendJson(res, 403, { error: authError }, { close: true });
        return;
      }

      if (state !== "open") {
        sendJson(res, 409, { error: "Review session already settled" }, { close: true });
        return;
      }

      const bodyResult = await readRequestBody(req, MAX_REVIEW_BODY_BYTES);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.error }, { close: true });
        return;
      }

      if (pathname === "/__review/cancel") {
        if (state !== "open") {
          sendJson(res, 409, { error: "Review session already settled" }, { close: true });
          return;
        }
        state = "cancelled";
        try {
          await options.onCancel?.("browser");
        } catch (error) {
          stderr.write(`Review cancel handler error: ${error instanceof Error ? error.message : String(error)}\n`);
        }
        sendJson(res, 200, { ok: true }, { close: true });
        await waitForResponseDrain(res);
        await close();
        resolveDone({ status: "cancelled", reason: "browser" });
        return;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(bodyResult.text);
      } catch {
        sendJson(res, 400, { error: "Invalid JSON body" });
        return;
      }

      const validated = safeParseReviewSubmission(parsedJson);
      if (!validated.ok) {
        sendJson(res, 400, { error: validated.issues.join("; ") });
        return;
      }

      if (state !== "open") {
        sendJson(res, 409, { error: "Review session already settled" }, { close: true });
        return;
      }
      state = "settling";

      const enriched = resolveSubmissionEnrichments(validated.value, snapshots);
      try {
        await options.onSubmit(enriched);
      } catch (error) {
        state = "open";
        const message = error instanceof Error ? error.message : String(error);
        sendJson(res, 500, { error: message });
        return;
      }

      state = "settled";
      sendJson(res, 200, { ok: true }, { close: true });
      await waitForResponseDrain(res);
      await close();
      resolveDone({ status: "submitted", action: validated.value.action });
      return;
    }

    vite.middlewares(req, res, (err: unknown) => {
      if (res.writableEnded) return;
      if (err) {
        const message = err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown middleware error";
        stderr.write(`Review middleware error: ${message}\n`);
        res.statusCode = 500;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end("Internal Server Error\n");
        return;
      }
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Not Found\n");
    });
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        httpServer.removeListener("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        httpServer.removeListener("error", onError);
        resolve();
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(options.port ?? 0, "127.0.0.1");
    });
  } catch (error) {
    await vite.close();
    throw error;
  }

  const address = httpServer.address();
  if (!address || typeof address === "string") {
    await close();
    throw new Error("Failed to determine bound review server port");
  }
  const actualPort = address.port;
  expectedHost = `127.0.0.1:${actualPort}`;
  expectedOrigin = `http://${expectedHost}`;
  const url = `${expectedOrigin}${targetPath}`;

  async function cancel(reason: CancelReason): Promise<boolean> {
    if (state !== "open") return false;
    state = "cancelled";
    try {
      await options.onCancel?.(reason);
    } catch (error) {
      stderr.write(`Review cancel handler error: ${error instanceof Error ? error.message : String(error)}\n`);
    }
    await close();
    resolveDone({ status: "cancelled", reason });
    return true;
  }

  return {
    url,
    origin: expectedOrigin,
    port: actualPort,
    sessionId,
    sessionToken,
    done,
    cancel,
    close,
  };
}
