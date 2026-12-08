import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { FileContentSource } from "../src/core/content/file-source.ts";
import { loadSnapshot } from "../src/core/content/snapshot.ts";
import { formatReviewJson, formatReviewMarkdown } from "../src/review/format.ts";
import { type CancelReason, startReviewServer } from "../src/review/server.ts";
import {
  type PreparedAtomicOutput,
  prepareAtomicOutput,
  resolveReviewTarget,
  siteRoutesForSnapshot,
  validateOutputPath,
} from "../src/review/target.ts";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const defaultPostsDir = join(repoRoot, "posts");
const MAX_TIMEOUT_SECONDS = 2_147_483;

function printUsage(): void {
  process.stderr.write(
    [
      "Usage: pnpm --silent run review [target] [options]",
      "",
      "Options:",
      "  --format <markdown|json>  Output format (default: markdown)",
      "  --out <file>              Write feedback atomically to a new file (no overwrite)",
      "  --port <port>             Bind 127.0.0.1 port (default: 0 for ephemeral)",
      "  --no-open                 Do not launch the default browser",
      "  --timeout <seconds>       Abort after N seconds with exit code 1",
      "  --posts <dir>             Override posts directory (default: posts/)",
      "  -h, --help                Show this help message",
      "",
    ].join("\n"),
  );
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined) return 0;
  if (!/^\d+$/.test(raw)) throw new Error(`Invalid --port value "${raw}": expected 0..65535`);
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid --port value "${raw}": expected 0..65535`);
  }
  return port;
}

function parseTimeoutMs(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_TIMEOUT_SECONDS) {
    throw new Error(
      `Invalid --timeout value "${raw}": expected a positive number up to ${MAX_TIMEOUT_SECONDS} seconds`,
    );
  }
  return Math.ceil(seconds * 1000);
}

function parseFormat(raw: string | undefined): "markdown" | "json" {
  const format = raw ?? "markdown";
  if (format !== "markdown" && format !== "json") {
    throw new Error(`Invalid --format value "${format}": expected "markdown" or "json"`);
  }
  return format;
}

function openBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : process.platform === "linux" ? "xdg-open" : undefined;
  if (!command) {
    process.stderr.write(`Open this URL in your browser: ${url}\n`);
    return;
  }
  try {
    const child = spawn(command, [url], { stdio: "ignore", detached: true });
    child.on("error", (error) => {
      process.stderr.write(`Warning: could not launch browser (${error.message}). Open manually: ${url}\n`);
    });
    child.unref();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Warning: could not launch browser (${message}). Open manually: ${url}\n`);
  }
}

let activeStdoutReject: ((error: Error) => void) | undefined;

// Node can emit stdout "error" (e.g. EPIPE) on a tick after write() invokes its callback; keep a listener active.
function onStdoutError(error: Error): void {
  activeStdoutReject?.(error);
}

function writeStdout(content: string): Promise<void> {
  return new Promise((resolveWrite, rejectWrite) => {
    if (process.stdout.destroyed || process.stdout.writableEnded) {
      rejectWrite(new Error("stdout stream is closed"));
      return;
    }
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      if (activeStdoutReject === fail) activeStdoutReject = undefined;
      rejectWrite(error);
    };
    activeStdoutReject = fail;
    process.stdout.write(content, "utf8", (error) => {
      if (error) {
        fail(error);
        return;
      }
      if (settled) return;
      settled = true;
      if (activeStdoutReject === fail) activeStdoutReject = undefined;
      resolveWrite();
    });
  });
}

async function ensureOutputMissing(outPath: string): Promise<void> {
  try {
    await lstat(outPath);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  throw new Error(`Refusing to overwrite existing output path: "${outPath}"`);
}

function exitCodeForCancel(reason: CancelReason): number {
  if (reason === "browser" || reason === "sigint") return 130;
  if (reason === "sigterm") return 143;
  return 1;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    strict: true,
    options: {
      out: { type: "string" },
      format: { type: "string" },
      port: { type: "string" },
      "no-open": { type: "boolean", default: false },
      timeout: { type: "string" },
      posts: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    printUsage();
    return;
  }

  if (positionals.length > 1) {
    throw new Error(`Expected at most 1 positional target argument, got ${positionals.length}`);
  }

  const format = parseFormat(values.format);
  const port = parsePort(values.port);
  const timeoutMs = parseTimeoutMs(values.timeout);
  const postsDir = values.posts !== undefined ? resolve(process.cwd(), values.posts) : defaultPostsDir;

  const resolvedOut =
    values.out !== undefined
      ? validateOutputPath(values.out, {
          repoRoot,
          postsDir,
          protectedPostsDirs: [defaultPostsDir, postsDir],
          distDir: join(repoRoot, "dist"),
          cwd: process.cwd(),
        })
      : undefined;

  const snapshot = await loadSnapshot(new FileContentSource({ postsDir, repoRoot }));
  const routes = siteRoutesForSnapshot(snapshot);
  const targetPath = resolveReviewTarget({
    ...(positionals[0] !== undefined ? { target: positionals[0] } : {}),
    repoRoot,
    postsDir,
    routes,
    cwd: process.cwd(),
  });

  const server = await startReviewServer({
    repoRoot,
    postsDir,
    port,
    targetPath,
    stderr: process.stderr,
    async onSubmit(submission) {
      const formatted = format === "json" ? formatReviewJson(submission) : formatReviewMarkdown(submission);
      let prepared: PreparedAtomicOutput | undefined;
      try {
        if (resolvedOut !== undefined) {
          prepared = await prepareAtomicOutput(resolvedOut, formatted);
          await ensureOutputMissing(resolvedOut);
        }
        await writeStdout(formatted);
        if (prepared !== undefined) {
          await prepared.publish();
        }
      } catch (error) {
        await prepared?.cleanup();
        throw error;
      }
    },
  });

  const onSigInt = () => {
    void server.cancel("sigint");
  };
  const onSigTerm = () => {
    void server.cancel("sigterm");
  };
  process.on("SIGINT", onSigInt);
  process.on("SIGTERM", onSigTerm);
  process.stdout.on("error", onStdoutError);

  const timeoutTimer =
    timeoutMs !== undefined
      ? setTimeout(() => {
          process.stderr.write("Review session timed out.\n");
          void server.cancel("timeout");
        }, timeoutMs)
      : undefined;

  try {
    process.stderr.write(`Review preview ready: ${server.url}\n`);
    process.stderr.write("Press Ctrl+C or click Cancel in the browser to abort.\n");
    if (!values["no-open"]) {
      openBrowser(server.url);
    }

    const result = await server.done;
    if (result.status === "submitted") {
      process.exitCode = 0;
    } else {
      process.exitCode = exitCodeForCancel(result.reason);
    }
  } finally {
    if (timeoutTimer !== undefined) clearTimeout(timeoutTimer);
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
    process.stdout.off("error", onStdoutError);
    await server.close();
  }
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Error: ${message}\n`);
  process.exitCode = 1;
}
