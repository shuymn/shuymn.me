import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { createServer as createViteServer, type Logger } from "vite";
import { createSiteConfig } from "../../scripts/vite-site.ts";
import { type EnrichedReviewSubmission, resolveSubmissionEnrichments } from "./format.ts";
import { injectReviewOverlay } from "./html.ts";
import { findPostForRoute } from "./target.ts";
import { MAX_REQUEST_BODY_BYTES, type PageSnapshot, type ReviewAction, safeParseReviewSubmission } from "./types.ts";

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
      },
      async transformHtml(html, ctx) {
        ctx.res.setHeader("X-Frame-Options", "DENY");
        ctx.res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
        ctx.res.setHeader("Cache-Control", "no-store");

        const post = ctx.status === 200 ? findPostForRoute(ctx.pathname, ctx.snapshot) : undefined;
        let rawFile: string | undefined;
        let sourcePath: string | undefined;
        if (post) {
          const filePath = join(postsDir, post.locale === "en" ? "en" : "", `${post.slug}.md`);
          const defaultSourcePath = post.locale === "en" ? `posts/en/${post.slug}.md` : `posts/${post.slug}.md`;
          sourcePath =
            post.repoPath !== undefined && !post.repoPath.startsWith("..") ? post.repoPath : defaultSourcePath;
          try {
            rawFile = await readFile(filePath, "utf8");
          } catch {
            rawFile = undefined;
          }
        }
        const pageTitle = post?.title ?? extractHtmlTitle(html);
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
      onRenderError(error, _req, res) {
        const message = error instanceof Error ? error.message : String(error);
        stderr.write(`Review render error: ${message}\n`);
        res.statusCode = 500;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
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

      const bodyResult = await readRequestBody(req, MAX_REQUEST_BODY_BYTES);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.error }, { close: true });
        return;
      }

      if (pathname === "/__review/cancel") {
        // Synchronous state check + transition with zero await between check and set.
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

      // Synchronous state check + lock with zero await between check and set.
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
