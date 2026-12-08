import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const CHROME_BIN = process.env["CHROME_BIN"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const VISUAL_DIR = join(tmpdir(), "review-visual");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close();
        reject(new Error("Could not allocate free port"));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function stopProcess(proc, graceMs = 2_000) {
  if (!proc?.pid || proc.exitCode !== null || proc.signalCode !== null) return;
  try {
    process.kill(proc.pid, "SIGTERM");
  } catch {
    return;
  }
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        process.kill(proc.pid, "SIGKILL");
      } catch {
        // already gone
      }
      resolve();
    }, graceMs);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function spawnReviewCli(args) {
  const child = spawn(process.execPath, [join(repoRoot, "scripts/review.ts"), ...args], {
    cwd: repoRoot,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  let foundUrl;
  let resolveUrl;
  let rejectUrl;

  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
    if (!foundUrl) {
      const m = /http:\/\/127\.0\.0\.1:\d+\S*/.exec(stderr);
      if (m) {
        foundUrl = m[0];
        resolveUrl?.(foundUrl);
      }
    }
  });
  child.on("exit", () => {
    if (!foundUrl) rejectUrl?.(new Error(`Review CLI exited early.\nstderr:\n${stderr}`));
  });

  const waitForUrl = () => {
    if (foundUrl) return Promise.resolve(foundUrl);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for URL.\nstderr:\n${stderr}`)), 15_000);
      resolveUrl = (u) => {
        clearTimeout(timer);
        resolve(u);
      };
      rejectUrl = (e) => {
        clearTimeout(timer);
        reject(e);
      };
    });
  };

  const waitForExit = (timeoutMs = 15_000) =>
    new Promise((resolve, reject) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve({ code: child.exitCode, signal: child.signalCode });
        return;
      }
      const timer = setTimeout(() => {
        void stopProcess(child, 500);
        reject(new Error(`CLI did not exit in ${timeoutMs}ms.\nstderr:\n${stderr}`));
      }, timeoutMs);
      child.once("exit", (code, signal) => {
        clearTimeout(timer);
        resolve({ code, signal });
      });
    });

  return { child, waitForUrl, waitForExit, getStdout: () => stdout, getStderr: () => stderr };
}

async function launchChrome(userDataDir) {
  const proc = spawn(
    CHROME_BIN,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  let stderr = "";
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Chrome did not print DevTools WS URL.\n${stderr}`)), 15_000);
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(stderr);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited with ${code}.\n${stderr}`));
    });
  });

  const debugOrigin = new URL(wsUrl).origin.replace(/^ws/, "http");
  const pagesRes = await fetch(`${debugOrigin}/json/list`);
  const targets = await pagesRes.json();
  const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  assert.ok(pageTarget, "Could not find Chrome page target");

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("WebSocket connect timeout")), 10_000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
    ws.addEventListener("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  let nextId = 1;
  const pending = new Map();
  const eventListeners = new Map();

  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id !== undefined) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
      else entry.resolve(msg.result);
    } else if (msg.method) {
      const set = eventListeners.get(msg.method);
      if (set) {
        for (const fn of set) fn(msg.params);
      }
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 15_000);
      pending.set(id, {
        method,
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  function onceEvent(method, timeoutMs = 15_000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        eventListeners.get(method)?.delete(handler);
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);
      const handler = (params) => {
        clearTimeout(timer);
        eventListeners.get(method)?.delete(handler);
        resolve(params);
      };
      if (!eventListeners.has(method)) eventListeners.set(method, new Set());
      eventListeners.get(method).add(handler);
    });
  }

  async function evaluate(expression) {
    const res = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser exception: ${res.exceptionDetails.text ?? JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async function waitFor(predicateExpr, label, timeoutMs = 10_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const ok = await evaluate(predicateExpr);
      if (ok) return ok;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`Timed out waiting for ${label}`);
  }

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 800,
    deviceScaleFactor: 2,
    mobile: false,
  });

  return { proc, ws, send, onceEvent, evaluate, waitFor };
}

async function navigateAndWait(cdp, url) {
  const loaded = cdp.onceEvent("Page.loadEventFired");
  await cdp.send("Page.navigate", { url });
  await loaded;
  await cdp.waitFor('Boolean(document.querySelector(".rv-launcher"))', "review overlay mount");
}

async function takeShot(cdp, name, { width, height, mobile, scheme }) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 2,
    mobile,
  });
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  await cdp.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(scheme)};`);
  await new Promise((r) => setTimeout(r, 120));
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  await writeFile(join(VISUAL_DIR, `${name}.png`), Buffer.from(data, "base64"));
}

async function main() {
  const workDir = await mkdtemp(join(tmpdir(), "shuymn-review-e2e-"));
  const postsDir = join(workDir, "posts");
  const chromeProfile = join(workDir, "chrome-profile");
  await mkdir(postsDir, { recursive: true });
  await mkdir(chromeProfile, { recursive: true });
  await mkdir(VISUAL_DIR, { recursive: true });

  await writeFile(
    join(postsDir, "2026-01-01-page-a.md"),
    [
      "---",
      'title: "ブラウザ検証記事A"',
      "---",
      "",
      "## 導入",
      "",
      "最初の単一テキスト段落です。ここをレビュー対象にします。",
      "",
      "インライン要素として[リンク先の説明](https://example.com)と**重要な太字**と`inlineCode`が混ざる段落です。",
      "",
      "トリプルクリック相当の要素境界選択をテストする段落です。",
      "",
      "## 重複箇所",
      "",
      "全く同じテキストが二回登場します。",
      "",
      "間のクッション段落。",
      "",
      "全く同じテキストが二回登場します。",
      "",
      "```bash",
      "pnpm --silent run review --format json",
      "echo 'review highlight contrast check'",
      "```",
      "",
    ].join("\n"),
    "utf8",
  );

  await writeFile(
    join(postsDir, "2026-01-02-page-b.md"),
    [
      "---",
      'title: "ブラウザ検証記事B"',
      "---",
      "",
      "## セクションB",
      "",
      "二ページ目の本文テキストです。ここから一括送信します。",
      "",
    ].join("\n"),
    "utf8",
  );

  const fixedPort = await getFreePort();
  let cdp;
  let cli1;
  let cli2;
  let cli3;

  try {
    cdp = await launchChrome(chromeProfile);

    // Session 1: Page A -> select/add/edit/delete/reload -> Page B -> add -> submit
    cli1 = spawnReviewCli([
      "2026-01-01-page-a",
      "--no-open",
      "--format",
      "json",
      "--port",
      String(fixedPort),
      "--posts",
      postsDir,
    ]);
    const pageAUrl = await cli1.waitForUrl();
    const origin = new URL(pageAUrl).origin;
    await navigateAndWait(cdp, pageAUrl);

    const initialMainHtml = await cdp.evaluate('document.querySelector("main").innerHTML');

    // 1. Single-node selection + pointerdown floating trigger
    await cdp.evaluate(`(() => {
      const p = [...document.querySelectorAll(".prose p")].find((el) => el.textContent.includes("単一テキスト段落"));
      const text = p.firstChild;
      const start = text.data.indexOf("単一テキスト段落");
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, start + "単一テキスト段落".length);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    })()`);
    await cdp.waitFor('document.querySelector(".rv-selection-popover")?.matches(":popover-open")', "selection popover");
    await cdp.evaluate(`(() => {
      const btn = document.querySelector(".rv-add-btn");
      btn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    })()`);
    await cdp.waitFor('Boolean(document.querySelector(".rv-composer textarea"))', "composer open");
    await cdp.evaluate(`(() => {
      const ta = document.querySelector(".rv-composer textarea");
      ta.value = "初回のコメント";
      document.querySelector(".rv-composer").requestSubmit();
    })()`);
    await cdp.waitFor('document.querySelectorAll(".rv-card").length === 1', "first comment card");

    // 2. Cross-element selection across <a>, <strong>, <code>
    await cdp.evaluate(`(() => {
      const p = [...document.querySelectorAll(".prose p")].find((el) => el.textContent.includes("リンク先の説明"));
      const linkText = p.querySelector("a").firstChild;
      const codeText = p.querySelector("code").firstChild;
      const range = document.createRange();
      range.setStart(linkText, 0);
      range.setEnd(codeText, codeText.data.length);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new KeyboardEvent("keydown", { altKey: true, shiftKey: true, code: "KeyC", bubbles: true }));
    })()`);
    await cdp.waitFor('Boolean(document.querySelector(".rv-composer textarea"))', "cross-element composer");
    await cdp.evaluate(`(() => {
      const ta = document.querySelector(".rv-composer textarea");
      ta.value = "インライン跨ぎコメント";
      document.querySelector(".rv-composer").requestSubmit();
    })()`);
    await cdp.waitFor('document.querySelectorAll(".rv-card").length === 2', "second comment card");

    // 3. Triple-click / Element-endpoint selection (startContainer=p, endContainer=next block)
    await cdp.evaluate(`(() => {
      const p = [...document.querySelectorAll(".prose p")].find((el) => el.textContent.includes("トリプルクリック"));
      const range = document.createRange();
      range.setStart(p, 0);
      range.setEnd(p.nextElementSibling, 0);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new KeyboardEvent("keydown", { altKey: true, shiftKey: true, code: "KeyC", bubbles: true }));
    })()`);
    await cdp.waitFor('Boolean(document.querySelector(".rv-composer textarea"))', "element-endpoint composer");
    const elementEndpointQuote = await cdp.evaluate('document.querySelector(".rv-composer .rv-quote")?.textContent');
    assert.equal(elementEndpointQuote, "トリプルクリック相当の要素境界選択をテストする段落です。");
    await cdp.evaluate(`(() => {
      const ta = document.querySelector(".rv-composer textarea");
      ta.value = "要素境界テスト（削除対象）";
      document.querySelector(".rv-composer").requestSubmit();
    })()`);
    await cdp.waitFor('document.querySelectorAll(".rv-card").length === 3', "third comment card");

    // 3b. Client-side field limit guard preserves composer textarea text and succeeds after shortening
    await cdp.evaluate(`(() => {
      const p = [...document.querySelectorAll(".prose p")].find((el) => el.textContent.includes("クッション"));
      const range = document.createRange();
      range.selectNodeContents(p);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new KeyboardEvent("keydown", { altKey: true, shiftKey: true, code: "KeyC", bubbles: true }));
    })()`);
    await cdp.waitFor('Boolean(document.querySelector(".rv-composer textarea"))', "oversized composer");
    await cdp.evaluate(`(() => {
      const ta = document.querySelector(".rv-composer textarea");
      ta.value = "x".repeat(16001);
      document.querySelector(".rv-composer").requestSubmit();
    })()`);
    await cdp.waitFor('Boolean(document.querySelector(".rv-status[data-kind=\\"error\\"]"))', "oversized draft error");
    const preservedComposerLen = await cdp.evaluate('document.querySelector(".rv-composer textarea")?.value.length');
    assert.equal(preservedComposerLen, 16001, "composer textarea must preserve user text on validation error");
    // Shorten in place and save -> succeeds, then delete so remaining assertions keep 3 cards
    await cdp.evaluate(`(() => {
      const ta = document.querySelector(".rv-composer textarea");
      ta.value = "短縮後のテストコメント";
      document.querySelector(".rv-composer").requestSubmit();
    })()`);
    await cdp.waitFor('document.querySelectorAll(".rv-card").length === 4', "shortened composer saved");
    await cdp.evaluate(`(() => {
      const card = [...document.querySelectorAll(".rv-card")].find((c) => c.textContent.includes("短縮後のテストコメント"));
      const delBtn = [...card.querySelectorAll("button")].find((b) => b.textContent === "削除");
      delBtn.click();
    })()`);
    await cdp.waitFor('document.querySelectorAll(".rv-card").length === 3', "shortened comment deleted");

    // 4. Duplicate paragraph: select the SECOND occurrence
    const secondDupOffset = await cdp.evaluate(`(() => {
      const ps = [...document.querySelectorAll(".prose p")].filter((el) => el.textContent.trim() === "全く同じテキストが二回登場します。");
      if (ps.length !== 2) throw new Error("Expected 2 duplicate paragraphs");
      const range = document.createRange();
      range.selectNodeContents(ps[1]);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new KeyboardEvent("keydown", { altKey: true, shiftKey: true, code: "KeyC", bubbles: true }));
      return ps[1].textContent;
    })()`);
    assert.equal(secondDupOffset, "全く同じテキストが二回登場します。");
    await cdp.waitFor('Boolean(document.querySelector(".rv-composer textarea"))', "duplicate composer");
    await cdp.evaluate(`(() => {
      const ta = document.querySelector(".rv-composer textarea");
      ta.value = "二回目の重複段落へのコメント";
      document.querySelector(".rv-composer").requestSubmit();
    })()`);
    await cdp.waitFor('document.querySelectorAll(".rv-card").length === 4', "fourth comment card");

    // 5. Edit comment #1 (triggering validation error first to verify textarea text is preserved) and Delete comment #3
    await cdp.evaluate(`(() => {
      const firstCard = document.querySelectorAll(".rv-card")[0];
      const editBtn = [...firstCard.querySelectorAll("button")].find((b) => b.textContent === "編集");
      editBtn.click();
    })()`);
    await cdp.waitFor('Boolean(document.querySelector(".rv-card form textarea"))', "edit form");
    await cdp.evaluate(`(() => {
      const form = document.querySelector(".rv-card form");
      form.querySelector("textarea").value = "y".repeat(16001);
      form.requestSubmit();
    })()`);
    await cdp.waitFor('Boolean(document.querySelector(".rv-status[data-kind=\\"error\\"]"))', "oversized edit error");
    const preservedEditLen = await cdp.evaluate('document.querySelector(".rv-card form textarea")?.value.length');
    assert.equal(preservedEditLen, 16001, "inline edit textarea must preserve user text on validation error");
    await cdp.evaluate(`(() => {
      const form = document.querySelector(".rv-card form");
      form.querySelector("textarea").value = "編集後の初回コメント";
      form.requestSubmit();
    })()`);
    await cdp.waitFor(
      'document.querySelectorAll(".rv-card")[0].textContent.includes("編集後の初回コメント")',
      "edited text",
    );

    await cdp.evaluate(`(() => {
      const card = [...document.querySelectorAll(".rv-card")].find((c) => c.textContent.includes("削除対象"));
      const delBtn = [...card.querySelectorAll("button")].find((b) => b.textContent === "削除");
      delBtn.click();
    })()`);
    await cdp.waitFor('document.querySelectorAll(".rv-card").length === 3', "after delete 3 cards");

    // 6. Verify CSS.highlights populated AND <main> DOM 100% unmutated
    const highlightCheck = await cdp.evaluate(`(() => {
      const all = CSS.highlights.get("shuymn-review-comment");
      const active = CSS.highlights.get("shuymn-review-active");
      return {
        allSize: all ? all.size : 0,
        activeSize: active ? active.size : 0,
        mainUnchanged: document.querySelector("main").innerHTML === ${JSON.stringify(initialMainHtml)},
      };
    })()`);
    assert.ok(
      highlightCheck.allSize + highlightCheck.activeSize >= 3,
      `Expected highlights, got ${JSON.stringify(highlightCheck)}`,
    );
    assert.equal(highlightCheck.mainUnchanged, true, "<main> DOM must remain completely unmutated");

    // 7. Capture visual screenshots across light/dark & desktop/mobile
    await takeShot(cdp, "desktop-light", { width: 1280, height: 800, mobile: false, scheme: "light" });
    await takeShot(cdp, "desktop-dark", { width: 1280, height: 800, mobile: false, scheme: "dark" });
    await takeShot(cdp, "mobile-light", { width: 390, height: 844, mobile: true, scheme: "light" });
    await takeShot(cdp, "mobile-dark", { width: 390, height: 844, mobile: true, scheme: "dark" });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 2,
      mobile: false,
    });

    // 8. Reload Page A and verify draft + duplicate exact-offset restoration
    const reloadLoaded = cdp.onceEvent("Page.loadEventFired");
    await cdp.send("Page.reload");
    await reloadLoaded;
    await cdp.waitFor('Boolean(document.querySelector(".rv-launcher"))', "overlay after reload");
    const afterReload = await cdp.evaluate(`(() => {
      document.querySelector(".rv-launcher").click();
      const cards = [...document.querySelectorAll(".rv-card")].map((c) => ({
        text: c.querySelector(".rv-comment-text")?.textContent,
        unanchored: Boolean(c.querySelector(".rv-badge-unanchored")),
      }));
      const hlAll = CSS.highlights.get("shuymn-review-comment");
      const ranges = hlAll ? [...hlAll] : [];
      const ps = [...document.querySelectorAll(".prose p")].filter((el) => el.textContent.trim() === "全く同じテキストが二回登場します。");
      const secondPText = ps[1]?.firstChild;
      const highlightsSecondDuplicate = ranges.some((r) => r.startContainer === secondPText);
      const highlightsFirstDuplicate = ranges.some((r) => r.startContainer === ps[0]?.firstChild);
      return { cards, highlightsSecondDuplicate, highlightsFirstDuplicate };
    })()`);
    assert.equal(afterReload.cards.length, 3);
    assert.equal(afterReload.cards[0].text, "編集後の初回コメント");
    assert.equal(
      afterReload.cards.every((c) => !c.unanchored),
      true,
    );
    assert.equal(afterReload.highlightsSecondDuplicate, true, "Duplicate must re-anchor to 2nd occurrence");
    assert.equal(afterReload.highlightsFirstDuplicate, false, "Duplicate must NOT highlight 1st occurrence");

    // 9. Navigate A -> B -> add comment + general note -> history.back() to A (bfcache/pageshow) -> Submit from A
    await navigateAndWait(cdp, `${origin}/posts/2026-01-02-page-b`);
    const otherPagesSummary = await cdp.evaluate(`(() => {
      document.querySelector(".rv-launcher").click();
      return document.querySelector(".rv-other-pages")?.textContent ?? "";
    })()`);
    assert.match(otherPagesSummary, /\/posts\/2026-01-01-page-a \(3件\)/);

    await cdp.evaluate(`(() => {
      const p = document.querySelector(".prose p");
      const range = document.createRange();
      range.selectNodeContents(p);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new KeyboardEvent("keydown", { altKey: true, shiftKey: true, code: "KeyC", bubbles: true }));
    })()`);
    await cdp.waitFor('Boolean(document.querySelector(".rv-composer textarea"))', "page B composer");
    await cdp.evaluate(`(() => {
      document.querySelector(".rv-composer textarea").value = "ページBのコメント";
      document.querySelector(".rv-composer").requestSubmit();
      const general = document.querySelector("#rv-general-comment");
      general.value = "全体メモ：2記事まとめて確認しました";
      general.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await cdp.waitFor('document.querySelector(".rv-btn-primary")?.textContent === "送信 (全4件)"', "submit count 4");

    // Navigate back to Page A via history.back() and verify draft sync (including pageshow bfcache restore)
    await cdp.evaluate(`window.history.back();`);
    await cdp.waitFor(
      'location.pathname === "/posts/2026-01-01-page-a" && Boolean(document.querySelector(".rv-launcher"))',
      "back to page A",
    );
    const backState = await cdp.evaluate(`(() => {
      // Also exercise the persisted pageshow path directly in case no-store disabled bfcache
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      const drawer = document.querySelector(".rv-drawer");
      if (!drawer.matches(":popover-open")) document.querySelector(".rv-launcher").click();
      return {
        otherPages: document.querySelector(".rv-other-pages")?.textContent ?? "",
        submitLabel: document.querySelector(".rv-footer-actions .rv-btn-primary")?.textContent ?? "",
        general: document.querySelector("#rv-general-comment")?.value ?? "",
      };
    })()`);
    assert.match(backState.otherPages, /\/posts\/2026-01-02-page-b \(1件\)/);
    assert.equal(backState.submitLabel, "送信 (全4件)");
    assert.equal(backState.general, "全体メモ：2記事まとめて確認しました");

    await cdp.evaluate(`document.querySelector(".rv-footer-actions .rv-btn-primary").click();`);
    await cdp.waitFor(
      'document.querySelector(".rv-terminal")?.textContent?.includes("送信しました")',
      "submitted confirmation",
    );

    const exit1 = await cli1.waitForExit();
    assert.equal(exit1.code, 0);
    const payload = JSON.parse(cli1.getStdout());
    assert.equal(payload.action, "submit");
    assert.equal(payload.generalComment, "全体メモ：2記事まとめて確認しました");
    assert.equal(payload.pages.length, 2);
    const pageA = payload.pages.find((p) => p.pagePath === "/posts/2026-01-01-page-a");
    const pageB = payload.pages.find((p) => p.pagePath === "/posts/2026-01-02-page-b");
    assert.ok(pageA && pageB);
    assert.equal(pageA.comments.length, 3);
    assert.equal(pageA.comments[0].comment, "編集後の初回コメント");
    assert.deepEqual(pageA.comments[0].sourceLines, { startLine: 7, endLine: 7 });
    assert.deepEqual(pageA.comments[1].sourceLines, { startLine: 9, endLine: 9 });
    // Second duplicate paragraph is on line 19 (not line 15!)
    assert.deepEqual(pageA.comments[2].sourceLines, { startLine: 19, endLine: 19 });
    assert.equal(pageB.comments.length, 1);
    assert.deepEqual(pageB.comments[0].sourceLines, { startLine: 7, endLine: 7 });

    // 10. Same-port restart isolation after an UNSUBMITTED session (storage NOT cleared by browser)
    cli2 = spawnReviewCli([
      "2026-01-01-page-a",
      "--no-open",
      "--format",
      "json",
      "--port",
      String(fixedPort),
      "--posts",
      postsDir,
    ]);
    const pageAUrl2 = await cli2.waitForUrl();
    assert.equal(pageAUrl2, pageAUrl);
    await navigateAndWait(cdp, pageAUrl2);
    // Test multi-comment 256 KiB total payload byte cap (each comment <= 16,000 chars individually)
    const byteCapResult = await cdp.evaluate(`(() => {
      const p = document.querySelector(".prose p");
      const openComposer = () => {
        const range = document.createRange();
        range.selectNodeContents(p);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new KeyboardEvent("keydown", { altKey: true, shiftKey: true, code: "KeyC", bubbles: true }));
      };
      // 17 comments x 15,000 ASCII chars ~= 255 KB (+ JSON overhead > 256 KiB on 17th or 18th)
      let rejectedOnIndex = -1;
      let preservedTextLen = 0;
      let errorText = "";
      for (let i = 0; i < 18; i++) {
        openComposer();
        const ta = document.querySelector(".rv-composer textarea");
        const chunk = "a".repeat(15000);
        ta.value = chunk;
        document.querySelector(".rv-composer").requestSubmit();
        const err = document.querySelector('.rv-status[data-kind="error"]');
        if (err) {
          rejectedOnIndex = i;
          preservedTextLen = document.querySelector(".rv-composer textarea")?.value.length ?? 0;
          errorText = err.textContent ?? "";
          break;
        }
      }
      return {
        rejectedOnIndex,
        preservedTextLen,
        errorText,
        savedCards: document.querySelectorAll(".rv-card").length,
      };
    })()`);
    assert.ok(
      byteCapResult.rejectedOnIndex > 0,
      `expected 256 KiB cap rejection, got ${JSON.stringify(byteCapResult)}`,
    );
    assert.equal(byteCapResult.preservedTextLen, 15000, "256 KiB cap error must preserve textarea text");
    assert.match(byteCapResult.errorText, /256 KiB/);
    assert.ok(byteCapResult.savedCards >= 15, "valid comments before byte cap must remain saved in sessionStorage");

    // Terminate Session 2 via SIGTERM without clearing sessionStorage
    cli2.child.kill("SIGTERM");
    const exit2 = await cli2.waitForExit();
    assert.equal(exit2.code, 143);
    assert.equal(cli2.getStdout(), "");

    // Start Session 3 on the EXACT same port and verify Session 2's lingering sessionStorage key does NOT leak
    cli3 = spawnReviewCli([
      "2026-01-01-page-a",
      "--no-open",
      "--format",
      "json",
      "--port",
      String(fixedPort),
      "--posts",
      postsDir,
    ]);
    const pageAUrl3 = await cli3.waitForUrl();
    assert.equal(pageAUrl3, pageAUrl);
    await navigateAndWait(cdp, pageAUrl3);
    const session3Clean = await cdp.evaluate(`(() => {
      document.querySelector(".rv-launcher").click();
      return {
        badge: document.querySelector(".rv-launcher-badge")?.textContent,
        cards: document.querySelectorAll(".rv-card").length,
        general: document.querySelector("#rv-general-comment")?.value,
      };
    })()`);
    assert.deepEqual(session3Clean, { badge: "0", cards: 0, general: "" });

    // Cancel Session 3 via browser Cancel button
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll(".rv-footer-actions button")].find((b) => b.textContent === "キャンセル");
      btn.click();
    })()`);
    await cdp.waitFor(
      'document.querySelector(".rv-terminal")?.textContent?.includes("キャンセルしました")',
      "cancel confirmation",
    );
    const exit3 = await cli3.waitForExit();
    assert.equal(exit3.code, 130);
    assert.equal(cli3.getStdout(), "");

    console.log(`Browser E2E verification PASSED. Screenshots saved to ${VISUAL_DIR}`);
  } finally {
    try {
      cdp?.ws?.close();
    } catch {
      // ignore
    }
    await Promise.all([
      stopProcess(cdp?.proc),
      stopProcess(cli1?.child),
      stopProcess(cli2?.child),
      stopProcess(cli3?.child),
    ]);
    await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  }
}

await main();
