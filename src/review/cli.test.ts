import assert from "node:assert/strict";
import { spawn, type ChildProcessByStdio } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { REVIEW_CONFIG_ELEMENT_ID } from "./html.ts";
import type { ReviewClientConfig } from "./types.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const tempDirs: string[] = [];
const spawnedPids = new Set<number>();

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeFixturePosts(): Promise<string> {
  const dir = await makeTempDir("shuymn-review-cli-");
  const postsDir = join(dir, "posts");
  await mkdir(postsDir, { recursive: true });
  await writeFile(
    join(postsDir, "2026-01-01-cli-post.md"),
    [
      "---",
      'title: "CLI Test Post"',
      "---",
      "",
      "## Section One",
      "",
      "Check this exact passage for CLI review.",
      "",
    ].join("\n"),
    "utf8",
  );
  return postsDir;
}

type RunningCli = {
  readonly child: ChildProcessByStdio<null, Readable, Readable>;
  readonly getStdout: () => string;
  readonly getStderr: () => string;
  readonly waitForUrl: () => Promise<string>;
  readonly waitForExit: (
    timeoutMs?: number,
  ) => Promise<{ readonly code: number | null; readonly signal: NodeJS.Signals | null }>;
};

function spawnCli(command: string, args: readonly string[]): RunningCli {
  const child = spawn(command, args, {
    cwd: repoRoot,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (child.pid !== undefined) spawnedPids.add(child.pid);
  let stdout = "";
  let stderr = "";
  let urlResolve: ((url: string) => void) | undefined;
  let urlReject: ((err: Error) => void) | undefined;
  let foundUrl: string | undefined;

  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
    if (!foundUrl) {
      const match = /http:\/\/127\.0\.0\.1:\d+\S*/.exec(stderr);
      if (match) {
        foundUrl = match[0];
        urlResolve?.(foundUrl);
      }
    }
  });
  child.on("exit", () => {
    if (child.pid !== undefined) spawnedPids.delete(child.pid);
    if (!foundUrl) {
      urlReject?.(new Error(`CLI exited before printing URL.\nstderr:\n${stderr}\nstdout:\n${stdout}`));
    }
  });

  const waitForUrl = (): Promise<string> => {
    if (foundUrl) return Promise.resolve(foundUrl);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for preview URL.\nstderr:\n${stderr}`));
      }, 15_000);
      urlResolve = (url) => {
        clearTimeout(timer);
        resolve(url);
      };
      urlReject = (err) => {
        clearTimeout(timer);
        reject(err);
      };
    });
  };

  const waitForExit = (timeoutMs = 15_000) =>
    new Promise<{ readonly code: number | null; readonly signal: NodeJS.Signals | null }>((resolve, reject) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve({ code: child.exitCode, signal: child.signalCode });
        return;
      }
      const timer = setTimeout(() => {
        if (child.pid !== undefined) {
          try {
            process.kill(child.pid, "SIGKILL");
          } catch {
            // already gone
          }
        }
        reject(new Error(`CLI did not exit within ${timeoutMs}ms.\nstderr:\n${stderr}`));
      }, timeoutMs);
      child.once("exit", (code, signal) => {
        clearTimeout(timer);
        resolve({ code, signal });
      });
    });

  return {
    child,
    getStdout: () => stdout,
    getStderr: () => stderr,
    waitForUrl,
    waitForExit,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function extractConfig(html: string): ReviewClientConfig {
  const marker = `<script type="application/json" id="${REVIEW_CONFIG_ELEMENT_ID}">`;
  const start = html.indexOf(marker);
  assert.ok(start !== -1);
  const end = html.indexOf("</script>", start + marker.length);
  assert.ok(end !== -1);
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

afterEach(async () => {
  for (const pid of spawnedPids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already exited
    }
  }
  spawnedPids.clear();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("CLAIM-R07 review CLI subprocess lifecycle and output contracts", () => {
  it("emits pure parseable JSON via pnpm --silent run review --format json and exits 0", async () => {
    const postsDir = await makeFixturePosts();
    const cli = spawnCli("pnpm", [
      "--silent",
      "run",
      "review",
      "2026-01-01-cli-post",
      "--no-open",
      "--format",
      "json",
      "--posts",
      postsDir,
    ]);

    const url = await cli.waitForUrl();
    const pageRes = await fetch(url);
    assert.equal(pageRes.status, 200);
    const config = extractConfig(await pageRes.text());
    const origin = new URL(url).origin;

    const submitRes = await fetch(`${origin}/__review/submit`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        "X-Review-Token": config.sessionToken,
      },
      body: JSON.stringify({
        action: "submit",
        generalComment: "Great draft",
        pages: [
          {
            pagePath: config.pagePath,
            pageTitle: config.pageTitle,
            pageVersion: config.pageVersion,
            comments: [
              {
                id: "c1",
                quote: { exact: "Check this exact passage for CLI review.", prefix: "", suffix: "" },
                range: { startOffset: 0, endOffset: 40 },
                quoteAmbiguous: false,
                comment: "Tighten phrasing",
                pageVersion: config.pageVersion,
                heading: "Section One",
              },
            ],
          },
        ],
      }),
    });
    assert.equal(submitRes.status, 200);

    const exit = await cli.waitForExit();
    assert.equal(exit.code, 0);
    // Pure JSON on stdout with zero banner/log noise
    const parsed: unknown = JSON.parse(cli.getStdout());
    assert.ok(isRecord(parsed));
    assert.equal(parsed["action"], "submit");
    assert.ok(Array.isArray(parsed["pages"]));
    const firstPage: unknown = parsed["pages"][0];
    assert.ok(isRecord(firstPage) && Array.isArray(firstPage["comments"]));
    const firstComment: unknown = firstPage["comments"][0];
    assert.ok(isRecord(firstComment));
    assert.deepEqual(firstComment["sourceLines"], { startLine: 7, endLine: 7 });
  });

  it("writes --out atomically, rejects existing --out upfront, and recovers cleanly on submit-time --out collision", async () => {
    const postsDir = await makeFixturePosts();
    const outDir = await makeTempDir("shuymn-review-out-");
    const existingOut = join(outDir, "already-exists.md");
    await writeFile(existingOut, "do not clobber", "utf8");

    // Existing file rejected upfront with exit 1 and empty stdout
    const failCli = spawnCli(process.execPath, [
      join(repoRoot, "scripts/review.ts"),
      "2026-01-01-cli-post",
      "--no-open",
      "--posts",
      postsDir,
      "--out",
      existingOut,
    ]);
    const failExit = await failCli.waitForExit();
    assert.equal(failExit.code, 1);
    assert.equal(failCli.getStdout(), "");
    assert.equal(await readFile(existingOut, "utf8"), "do not clobber");

    // Submit-time collision returns 500, does not clobber, leaves no temp files, emits no partial stdout, and allows clean JSON retry
    const raceOut = join(outDir, "race-out.json");
    const cli = spawnCli(process.execPath, [
      join(repoRoot, "scripts/review.ts"),
      "2026-01-01-cli-post",
      "--no-open",
      "--format",
      "json",
      "--posts",
      postsDir,
      "--out",
      raceOut,
    ]);
    const url = await cli.waitForUrl();
    const config = extractConfig(await (await fetch(url)).text());
    const origin = new URL(url).origin;

    // Create blocking file after CLI started
    await writeFile(raceOut, "created mid-session", "utf8");
    const body = JSON.stringify({
      action: "approve",
      generalComment: "Ship it",
      pages: [
        { pagePath: config.pagePath, pageTitle: config.pageTitle, pageVersion: config.pageVersion, comments: [] },
      ],
    });
    const firstTry = await fetch(`${origin}/__review/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, "X-Review-Token": config.sessionToken },
      body,
    });
    assert.equal(firstTry.status, 500);
    assert.equal(await readFile(raceOut, "utf8"), "created mid-session");
    assert.equal(cli.getStdout(), "");
    // Ensure sibling temp file was cleaned up
    const entriesAfterFail = await readdir(outDir);
    assert.ok(!entriesAfterFail.some((name) => name.startsWith(".review-tmp-")));

    // Remove blocking file and retry -> succeeds with 200 and emits exactly one valid JSON document on stdout
    await rm(raceOut);
    const secondTry = await fetch(`${origin}/__review/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, "X-Review-Token": config.sessionToken },
      body,
    });
    assert.equal(secondTry.status, 200);
    const exit = await cli.waitForExit();
    assert.equal(exit.code, 0);
    const written = await readFile(raceOut, "utf8");
    assert.equal(written, cli.getStdout());
    const parsedRetry: unknown = JSON.parse(cli.getStdout());
    assert.ok(isRecord(parsedRetry) && parsedRetry["action"] === "approve");
  });

  it("exits 130 with empty stdout on browser Cancel", async () => {
    const postsDir = await makeFixturePosts();
    const cli = spawnCli(process.execPath, [
      join(repoRoot, "scripts/review.ts"),
      "2026-01-01-cli-post",
      "--no-open",
      "--posts",
      postsDir,
    ]);
    const url = await cli.waitForUrl();
    const config = extractConfig(await (await fetch(url)).text());
    const origin = new URL(url).origin;

    const cancelRes = await fetch(`${origin}/__review/cancel`, {
      method: "POST",
      headers: { Origin: origin, "X-Review-Token": config.sessionToken },
      body: "{}",
    });
    assert.equal(cancelRes.status, 200);
    const exit = await cli.waitForExit();
    assert.equal(exit.code, 130);
    assert.equal(cli.getStdout(), "");
  });

  it("exits 130 on SIGINT, 143 on SIGTERM, and 1 on --timeout with empty stdout", async () => {
    const postsDir = await makeFixturePosts();

    // SIGINT -> 130
    const sigintCli = spawnCli(process.execPath, [
      join(repoRoot, "scripts/review.ts"),
      "2026-01-01-cli-post",
      "--no-open",
      "--posts",
      postsDir,
    ]);
    await sigintCli.waitForUrl();
    sigintCli.child.kill("SIGINT");
    const sigintExit = await sigintCli.waitForExit();
    assert.equal(sigintExit.code, 130);
    assert.equal(sigintCli.getStdout(), "");

    // SIGTERM -> 143
    const sigtermCli = spawnCli(process.execPath, [
      join(repoRoot, "scripts/review.ts"),
      "2026-01-01-cli-post",
      "--no-open",
      "--posts",
      postsDir,
    ]);
    await sigtermCli.waitForUrl();
    sigtermCli.child.kill("SIGTERM");
    const sigtermExit = await sigtermCli.waitForExit();
    assert.equal(sigtermExit.code, 143);
    assert.equal(sigtermCli.getStdout(), "");

    // --timeout -> 1
    const timeoutCli = spawnCli(process.execPath, [
      join(repoRoot, "scripts/review.ts"),
      "2026-01-01-cli-post",
      "--no-open",
      "--timeout",
      "0.4",
      "--posts",
      postsDir,
    ]);
    await timeoutCli.waitForUrl();
    const timeoutExit = await timeoutCli.waitForExit();
    assert.equal(timeoutExit.code, 1);
    assert.equal(timeoutCli.getStdout(), "");

    // --timeout above Node 32-bit timer max (> 2147483s) rejected upfront with exit 1
    const hugeTimeoutCli = spawnCli(process.execPath, [
      join(repoRoot, "scripts/review.ts"),
      "2026-01-01-cli-post",
      "--no-open",
      "--timeout",
      "2147484",
      "--posts",
      postsDir,
    ]);
    const hugeExit = await hugeTimeoutCli.waitForExit();
    assert.equal(hugeExit.code, 1);
    assert.equal(hugeTimeoutCli.getStdout(), "");
    assert.match(hugeTimeoutCli.getStderr(), /Invalid --timeout/);
    assert.doesNotMatch(hugeTimeoutCli.getStderr(), /Review preview ready/);
  });

  it("handles closed stdout pipe (EPIPE) without crashing, preserves published --out, returns 500, and stays cancellable", async () => {
    const postsDir = await makeFixturePosts();
    const outDir = await makeTempDir("shuymn-review-epipe-");
    const outFile = join(outDir, "published-before-epipe.md");
    const cli = spawnCli(process.execPath, [
      join(repoRoot, "scripts/review.ts"),
      "2026-01-01-cli-post",
      "--no-open",
      "--posts",
      postsDir,
      "--out",
      outFile,
    ]);
    const url = await cli.waitForUrl();
    const config = extractConfig(await (await fetch(url)).text());
    const origin = new URL(url).origin;

    // Close the child's stdout read end so writing to stdout triggers EPIPE
    cli.child.stdout.destroy();

    const submitRes = await fetch(`${origin}/__review/submit`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        "X-Review-Token": config.sessionToken,
      },
      body: JSON.stringify({
        action: "approve",
        generalComment: "EPIPE test",
        pages: [
          { pagePath: config.pagePath, pageTitle: config.pageTitle, pageVersion: config.pageVersion, comments: [] },
        ],
      }),
    });
    assert.equal(submitRes.status, 500);
    // Already-published --out file stays intact with zero leftover temp files, and stderr logs the write failure
    const entries = await readdir(outDir);
    assert.deepEqual(entries, ["published-before-epipe.md"]);
    assert.match(await readFile(outFile, "utf8"), /# Review Feedback/);
    assert.match(cli.getStderr(), /Review output delivery failed:/);

    // Server must still be alive and cleanly cancellable after recoverable EPIPE 500
    const cancelRes = await fetch(`${origin}/__review/cancel`, {
      method: "POST",
      headers: { Origin: origin, "X-Review-Token": config.sessionToken },
      body: "{}",
    });
    assert.equal(cancelRes.status, 200);
    const exit = await cli.waitForExit();
    assert.equal(exit.code, 130);
  });
});
