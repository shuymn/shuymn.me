import {
  MAX_COMMENTS_PER_PAGE,
  MAX_COMMENT_LENGTH,
  MAX_GENERAL_COMMENT_LENGTH,
  MAX_PAGES,
  MAX_PAGE_TITLE_LENGTH,
  MAX_QUOTE_LENGTH,
  MAX_REVIEW_BODY_BYTES,
  MAX_TOTAL_COMMENTS,
  clampTextSafe,
} from "../limits.ts";
import type { PageReviewPayload, ReviewAction, ReviewClientConfig, ReviewComment, ReviewSubmission } from "../types.ts";
import {
  type CapturedDomAnchor,
  buildMainTextStream,
  buildRangesForOffset,
  captureSelectionAnchor,
  scrollToRanges,
} from "./anchor.ts";
import { type TextStream, resolveAnchorOffset } from "./text-stream.ts";

const CONFIG_ELEMENT_ID = "shuymn-review-config";
const STORAGE_PREFIX = "shuymn-review:v1:";
const HIGHLIGHT_ALL = "shuymn-review-comment";
const HIGHLIGHT_ACTIVE = "shuymn-review-active";
const CLEANUP_KEY = "__shuymnReviewCleanup";

type StoredComment = ReviewComment & {
  readonly textHash: string;
};

type StoredPageDraft = {
  readonly pagePath: string;
  pageTitle: string;
  pageVersion: string;
  comments: StoredComment[];
};

type SessionDraft = {
  readonly pages: Record<string, StoredPageDraft>;
  generalComment: string;
};

type CleanupWindow = Window & {
  [CLEANUP_KEY]?: () => void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readConfig(): ReviewClientConfig | null {
  const el = document.getElementById(CONFIG_ELEMENT_ID);
  if (!el || !el.textContent) return null;
  try {
    const parsed: unknown = JSON.parse(el.textContent);
    if (
      !isRecord(parsed) ||
      typeof parsed["sessionId"] !== "string" ||
      typeof parsed["sessionToken"] !== "string" ||
      typeof parsed["pagePath"] !== "string" ||
      typeof parsed["pageTitle"] !== "string" ||
      typeof parsed["pageVersion"] !== "string" ||
      typeof parsed["targetPath"] !== "string"
    ) {
      return null;
    }
    const sourcePath = typeof parsed["sourcePath"] === "string" ? parsed["sourcePath"] : undefined;
    return {
      sessionId: parsed["sessionId"],
      sessionToken: parsed["sessionToken"],
      pagePath: parsed["pagePath"],
      pageTitle: clampTextSafe(parsed["pageTitle"], MAX_PAGE_TITLE_LENGTH),
      pageVersion: parsed["pageVersion"],
      targetPath: parsed["targetPath"],
      ...(sourcePath !== undefined ? { sourcePath } : {}),
    };
  } catch {
    return null;
  }
}

function createDraftStore(sessionId: string) {
  const key = `${STORAGE_PREFIX}${sessionId}`;
  let memoryFallback: SessionDraft = { pages: {}, generalComment: "" };

  function load(): SessionDraft {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return { pages: {}, generalComment: "" };
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && isRecord(parsed["pages"])) {
        const pages: Record<string, StoredPageDraft> = {};
        for (const [pageKey, entry] of Object.entries(parsed["pages"])) {
          if (
            isRecord(entry) &&
            typeof entry["pagePath"] === "string" &&
            typeof entry["pageTitle"] === "string" &&
            typeof entry["pageVersion"] === "string" &&
            Array.isArray(entry["comments"])
          ) {
            pages[pageKey] = {
              pagePath: entry["pagePath"],
              pageTitle: clampTextSafe(entry["pageTitle"], MAX_PAGE_TITLE_LENGTH),
              pageVersion: entry["pageVersion"],
              comments: entry["comments"].filter((item): item is StoredComment => isRecord(item)),
            };
          }
        }
        return {
          pages,
          generalComment: typeof parsed["generalComment"] === "string" ? parsed["generalComment"] : "",
        };
      }
      return { pages: {}, generalComment: "" };
    } catch {
      return memoryFallback;
    }
  }

  function save(draft: SessionDraft): void {
    memoryFallback = draft;
    try {
      window.sessionStorage.setItem(key, JSON.stringify(draft));
    } catch {
      // sessionStorage can be unavailable or full; keep in-memory draft for the active tab.
    }
  }

  function clear(): void {
    memoryFallback = { pages: {}, generalComment: "" };
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore storage errors on clear.
    }
  }

  return { load, save, clear };
}

function createCommentId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `rv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function supportsCssHighlights(): boolean {
  return typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight !== "undefined";
}

function mountReviewOverlay(config: ReviewClientConfig): () => void {
  const mainEl = document.querySelector<HTMLElement>("main");
  const controller = new AbortController();
  const { signal } = controller;
  const store = createDraftStore(config.sessionId);

  let stream: TextStream<Text> | null = mainEl ? buildMainTextStream(mainEl) : null;
  let draft = store.load();
  const existingPage = draft.pages[config.pagePath];
  if (existingPage) {
    existingPage.pageTitle = config.pageTitle;
    existingPage.pageVersion = config.pageVersion;
  }

  let activeCommentId: string | null = null;
  let editingCommentId: string | null = null;
  let pendingAnchor: CapturedDomAnchor | null = null;
  let hoverAnchor: CapturedDomAnchor | null = null;
  let busy = false;
  let terminalState: { readonly kind: "submitted" | "cancelled"; readonly message: string } | null = null;
  let statusNotice: { readonly kind: "info" | "error"; readonly message: string } | null = null;
  let previouslyFocused: HTMLElement | null = null;

  const root = document.createElement("div");
  root.className = "rv-root";
  root.dataset["sessionId"] = config.sessionId;

  const launcher = document.createElement("button");
  launcher.type = "button";
  launcher.className = "rv-launcher";
  launcher.setAttribute("aria-label", "レビューパネルを開く");
  const launcherLabel = document.createElement("span");
  launcherLabel.textContent = "レビュー";
  const launcherBadge = document.createElement("span");
  launcherBadge.className = "rv-launcher-badge";
  launcher.append(launcherLabel, launcherBadge);

  const selectionPopover = document.createElement("div");
  selectionPopover.className = "rv-selection-popover";
  selectionPopover.setAttribute("popover", "manual");
  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "rv-add-btn";
  addBtn.textContent = "コメント";
  selectionPopover.append(addBtn);

  const drawer = document.createElement("dialog");
  drawer.className = "rv-drawer";
  drawer.setAttribute("popover", "manual");
  drawer.setAttribute("aria-labelledby", "rv-drawer-title");

  const signalBar = document.createElement("div");
  signalBar.className = "rv-signal-bar";
  signalBar.setAttribute("aria-hidden", "true");

  const header = document.createElement("div");
  header.className = "rv-drawer-header";
  const headingGroup = document.createElement("div");
  headingGroup.className = "rv-drawer-heading-group";
  const drawerTitle = document.createElement("h2");
  drawerTitle.id = "rv-drawer-title";
  drawerTitle.className = "rv-drawer-title";
  drawerTitle.textContent = "レビュー";
  const drawerPath = document.createElement("p");
  drawerPath.className = "rv-drawer-path";
  drawerPath.textContent = config.sourcePath ?? config.pagePath;
  headingGroup.append(drawerTitle, drawerPath);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "rv-icon-btn";
  closeBtn.setAttribute("aria-label", "閉じる");
  closeBtn.textContent = "×";
  header.append(headingGroup, closeBtn);

  const statusSlot = document.createElement("div");
  statusSlot.className = "rv-status-slot";

  const drawerBody = document.createElement("div");
  drawerBody.className = "rv-drawer-body";

  const drawerFooter = document.createElement("div");
  drawerFooter.className = "rv-drawer-footer";

  const generalWrap = document.createElement("div");
  const generalLabel = document.createElement("label");
  generalLabel.className = "rv-label";
  generalLabel.htmlFor = "rv-general-comment";
  generalLabel.textContent = "全体コメント（任意）";
  const generalInput = document.createElement("textarea");
  generalInput.id = "rv-general-comment";
  generalInput.className = "rv-textarea";
  generalInput.rows = 2;
  generalInput.placeholder = "記事全体へのコメントがあれば入力…";
  generalInput.value = draft.generalComment;
  generalWrap.append(generalLabel, generalInput);

  const footerActions = document.createElement("div");
  footerActions.className = "rv-footer-actions";
  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "rv-btn rv-btn-primary";
  const footerSecondary = document.createElement("div");
  footerSecondary.className = "rv-footer-secondary";
  const approveBtn = document.createElement("button");
  approveBtn.type = "button";
  approveBtn.className = "rv-btn rv-btn-approve";
  approveBtn.textContent = "修正なしで完了";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "rv-btn rv-btn-quiet";
  cancelBtn.textContent = "キャンセル";
  footerSecondary.append(approveBtn, cancelBtn);
  footerActions.append(submitBtn, footerSecondary);
  drawerFooter.append(generalWrap, footerActions);

  drawer.append(signalBar, header, statusSlot, drawerBody, drawerFooter);
  root.append(launcher, selectionPopover, drawer);
  document.body.append(root);

  function getCurrentComments(): StoredComment[] {
    return draft.pages[config.pagePath]?.comments ?? [];
  }

  function ensureCurrentPageDraft(): StoredPageDraft {
    let page = draft.pages[config.pagePath];
    if (!page) {
      page = {
        pagePath: config.pagePath,
        pageTitle: config.pageTitle,
        pageVersion: config.pageVersion,
        comments: [],
      };
      draft.pages[config.pagePath] = page;
    }
    return page;
  }

  function totalCommentCount(): number {
    let total = 0;
    for (const page of Object.values(draft.pages)) {
      total += page.comments.length;
    }
    return total;
  }

  function isDrawerOpen(): boolean {
    return drawer.matches(":popover-open");
  }

  function isSelectionPopoverOpen(): boolean {
    return selectionPopover.matches(":popover-open");
  }

  function hideSelectionPopover(): void {
    hoverAnchor = null;
    if (isSelectionPopoverOpen()) {
      selectionPopover.hidePopover();
    }
  }

  function showSelectionPopover(anchor: CapturedDomAnchor): void {
    if (terminalState) return;
    hoverAnchor = anchor;
    if (!isSelectionPopoverOpen()) {
      selectionPopover.showPopover();
    }
    const popRect = selectionPopover.getBoundingClientRect();
    const width = popRect.width || 96;
    const height = popRect.height || 34;
    const margin = 8;
    const desiredLeft = anchor.rect.left + anchor.rect.width / 2 - width / 2;
    const left = clamp(desiredLeft, margin, Math.max(margin, window.innerWidth - width - margin));
    const aboveTop = anchor.rect.top - height - 8;
    const top =
      aboveTop >= margin
        ? aboveTop
        : clamp(anchor.rect.bottom + 8, margin, Math.max(margin, window.innerHeight - height - margin));
    selectionPopover.style.insetInlineStart = `${Math.round(left)}px`;
    selectionPopover.style.insetBlockStart = `${Math.round(top)}px`;
  }

  function openDrawer(): void {
    if (!isDrawerOpen()) {
      if (document.activeElement instanceof HTMLElement) {
        previouslyFocused = document.activeElement;
      }
      drawer.showPopover();
    }
  }

  function closeDrawer(): void {
    if (isDrawerOpen()) {
      drawer.hidePopover();
      const target = previouslyFocused && document.contains(previouslyFocused) ? previouslyFocused : launcher;
      target.focus();
      previouslyFocused = null;
    }
  }

  function syncHighlights(): void {
    if (!supportsCssHighlights()) return;
    CSS.highlights.delete(HIGHLIGHT_ALL);
    CSS.highlights.delete(HIGHLIGHT_ACTIVE);
    if (terminalState || !stream) return;

    const allRanges: Range[] = [];
    const activeRanges: Range[] = [];

    for (const comment of getCurrentComments()) {
      const resolved = resolveAnchorOffset(stream, comment);
      if (!resolved) continue;
      const ranges = buildRangesForOffset(stream, resolved);
      if (comment.id === activeCommentId) {
        activeRanges.push(...ranges);
      } else {
        allRanges.push(...ranges);
      }
    }

    if (pendingAnchor) {
      const pendingRanges = buildRangesForOffset(stream, pendingAnchor.range);
      activeRanges.push(...pendingRanges);
    }

    if (allRanges.length > 0) {
      const hl = new Highlight(...allRanges);
      hl.priority = 1;
      CSS.highlights.set(HIGHLIGHT_ALL, hl);
    }
    if (activeRanges.length > 0) {
      const hl = new Highlight(...activeRanges);
      hl.priority = 2;
      CSS.highlights.set(HIGHLIGHT_ACTIVE, hl);
    }
  }

  function updateFooterControls(): void {
    const total = totalCommentCount();
    launcherBadge.textContent = String(total);
    submitBtn.textContent = `送信 (全${total}件)`;
    const canSubmit = !busy && !terminalState && (total > 0 || draft.generalComment.trim().length > 0);
    submitBtn.disabled = !canSubmit;
    approveBtn.disabled = busy || terminalState !== null;
    cancelBtn.disabled = busy || terminalState !== null;
    generalInput.disabled = busy || terminalState !== null;
    launcher.hidden = terminalState !== null && isDrawerOpen();
  }

  const encoder = new TextEncoder();

  function buildPayloadFromDraft(candidate: SessionDraft, action: ReviewAction): ReviewSubmission {
    const pages: PageReviewPayload[] = [];
    for (const page of Object.values(candidate.pages)) {
      if (page.comments.length === 0) continue;
      pages.push({
        pagePath: page.pagePath,
        pageTitle: page.pageTitle,
        pageVersion: page.pageVersion,
        comments: page.comments.map(({ textHash: _omit, ...rest }) => rest),
      });
    }
    if (pages.length === 0) {
      pages.push({
        pagePath: config.pagePath,
        pageTitle: config.pageTitle,
        pageVersion: config.pageVersion,
        comments: [],
      });
    }
    return {
      action,
      generalComment: candidate.generalComment,
      pages,
    };
  }

  function validateCandidateDraft(candidate: SessionDraft): string | null {
    if (candidate.generalComment.length > MAX_GENERAL_COMMENT_LENGTH) {
      return `全体コメントは ${MAX_GENERAL_COMMENT_LENGTH.toLocaleString()} 文字以内にしてください。`;
    }
    const pagesWithComments = Object.values(candidate.pages).filter((page) => page.comments.length > 0);
    if (pagesWithComments.length > MAX_PAGES) {
      return `コメント対象ページ数は最大 ${MAX_PAGES} ページまでです。`;
    }
    let total = 0;
    for (const page of pagesWithComments) {
      if (page.comments.length > MAX_COMMENTS_PER_PAGE) {
        return `1ページあたりのコメント数は最大 ${MAX_COMMENTS_PER_PAGE} 件までです。`;
      }
      total += page.comments.length;
      for (const item of page.comments) {
        if (item.quote.exact.length > MAX_QUOTE_LENGTH) {
          return `引用テキストは ${MAX_QUOTE_LENGTH.toLocaleString()} 文字以内にしてください。`;
        }
        if (item.comment.length > MAX_COMMENT_LENGTH) {
          return `コメントは ${MAX_COMMENT_LENGTH.toLocaleString()} 文字以内にしてください。`;
        }
      }
    }
    if (total > MAX_TOTAL_COMMENTS) {
      return `コメント総数は最大 ${MAX_TOTAL_COMMENTS} 件までです。`;
    }
    // Validate against the longest action name ("approve") so passing drafts fit both submit and approve.
    const payload = buildPayloadFromDraft(candidate, "approve");
    const byteLength = encoder.encode(JSON.stringify(payload)).byteLength;
    if (byteLength > MAX_REVIEW_BODY_BYTES) {
      return `レビュー全体のサイズ上限 (${Math.floor(MAX_REVIEW_BODY_BYTES / 1024)} KiB) を超えています。コメントを短くしてください。`;
    }
    return null;
  }

  function renderStatusNotice(): void {
    statusSlot.textContent = "";
    if (!statusNotice || terminalState) return;
    const notice = document.createElement("div");
    notice.className = "rv-status";
    notice.dataset["kind"] = statusNotice.kind;
    notice.setAttribute("role", statusNotice.kind === "error" ? "alert" : "status");
    notice.textContent = statusNotice.message;
    statusSlot.append(notice);
  }

  function setStatusNotice(next: { readonly kind: "info" | "error"; readonly message: string } | null): void {
    statusNotice = next;
    renderStatusNotice();
  }

  function cloneDraftWithCurrentComments(nextComments: StoredComment[]): SessionDraft {
    const nextPages: Record<string, StoredPageDraft> = { ...draft.pages };
    if (nextComments.length === 0) {
      delete nextPages[config.pagePath];
    } else {
      nextPages[config.pagePath] = {
        pagePath: config.pagePath,
        pageTitle: config.pageTitle,
        pageVersion: config.pageVersion,
        comments: nextComments,
      };
    }
    return { pages: nextPages, generalComment: draft.generalComment };
  }

  function reloadFromStorage(): void {
    draft = store.load();
    const restoredPage = draft.pages[config.pagePath];
    if (restoredPage) {
      restoredPage.pageTitle = config.pageTitle;
      restoredPage.pageVersion = config.pageVersion;
    }
    generalInput.value = draft.generalComment;
    if (mainEl) stream = buildMainTextStream(mainEl);
    syncHighlights();
    renderDrawerBody();
  }

  function renderDrawerBody(): void {
    renderStatusNotice();
    drawerBody.textContent = "";

    if (terminalState) {
      const panel = document.createElement("div");
      panel.className = "rv-terminal";
      panel.setAttribute("role", "status");
      const msg = document.createElement("p");
      msg.textContent = terminalState.message;
      panel.append(msg);
      drawerBody.append(panel);
      updateFooterControls();
      return;
    }

    const otherPages = Object.values(draft.pages).filter(
      (page) => page.pagePath !== config.pagePath && page.comments.length > 0,
    );
    if (otherPages.length > 0) {
      const banner = document.createElement("section");
      banner.className = "rv-other-pages";
      const heading = document.createElement("p");
      heading.className = "rv-other-pages-title";
      heading.textContent = "他ページの下書き（送信に含まれます）";
      const list = document.createElement("ul");
      list.className = "rv-other-pages-list";
      for (const other of otherPages) {
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.href = other.pagePath;
        link.textContent = `${other.pagePath} (${other.comments.length}件)`;
        li.append(link);
        list.append(li);
      }
      banner.append(heading, list);
      drawerBody.append(banner);
    }

    if (pendingAnchor) {
      const anchor = pendingAnchor;
      const composer = document.createElement("form");
      composer.className = "rv-composer";

      const meta = document.createElement("div");
      meta.className = "rv-card-meta";
      meta.textContent = anchor.heading ? `新規コメント · ${anchor.heading}` : "新規コメント";

      const quoteEl = document.createElement("blockquote");
      quoteEl.className = "rv-quote";
      quoteEl.textContent = anchor.quote.exact;

      const textarea = document.createElement("textarea");
      textarea.className = "rv-textarea";
      textarea.rows = 3;
      textarea.placeholder = "指摘や改善案を入力… (Cmd/Ctrl+Enter で保存)";
      textarea.setAttribute("aria-label", "新規コメント本文");

      const row = document.createElement("div");
      row.className = "rv-row";
      const saveBtn = document.createElement("button");
      saveBtn.type = "submit";
      saveBtn.className = "rv-btn rv-btn-primary";
      saveBtn.textContent = "保存";
      const discardBtn = document.createElement("button");
      discardBtn.type = "button";
      discardBtn.className = "rv-btn";
      discardBtn.textContent = "やめる";
      row.append(saveBtn, discardBtn);

      const commitNew = () => {
        const text = textarea.value.trim();
        if (!text) {
          textarea.focus();
          return;
        }
        const newComment: StoredComment = {
          id: createCommentId(),
          quote: anchor.quote,
          range: anchor.range,
          quoteAmbiguous: anchor.quoteAmbiguous,
          inProse: anchor.inProse,
          comment: text,
          pageVersion: config.pageVersion,
          textHash: anchor.textHash,
          ...(anchor.heading !== undefined ? { heading: anchor.heading } : {}),
          ...(anchor.headingId !== undefined ? { headingId: anchor.headingId } : {}),
          createdAt: new Date().toISOString(),
        };
        const candidate = cloneDraftWithCurrentComments([...getCurrentComments(), newComment]);
        const limitError = validateCandidateDraft(candidate);
        if (limitError) {
          setStatusNotice({ kind: "error", message: limitError });
          textarea.focus();
          return;
        }
        const page = ensureCurrentPageDraft();
        page.comments.push(newComment);
        store.save(draft);
        pendingAnchor = null;
        activeCommentId = newComment.id;
        setStatusNotice(null);
        window.getSelection()?.removeAllRanges();
        syncHighlights();
        renderDrawerBody();
      };

      composer.addEventListener("submit", (event) => {
        event.preventDefault();
        commitNew();
      });
      textarea.addEventListener("keydown", (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          commitNew();
        }
      });
      discardBtn.addEventListener("click", () => {
        pendingAnchor = null;
        syncHighlights();
        renderDrawerBody();
      });

      composer.append(meta, quoteEl, textarea, row);
      drawerBody.append(composer);
      queueMicrotask(() => textarea.focus());
    }

    const ordered = getCurrentComments()
      .map((comment, idx) => ({ comment, idx }))
      .toSorted(
        (a, b) =>
          a.comment.range.startOffset - b.comment.range.startOffset ||
          a.comment.range.endOffset - b.comment.range.endOffset ||
          a.idx - b.idx,
      );

    if (ordered.length === 0 && !pendingAnchor) {
      const empty = document.createElement("p");
      empty.className = "rv-empty";
      empty.textContent = "本文のテキストを選択するとコメントを追加できます（ショートカット: Alt+Shift+C）。";
      drawerBody.append(empty);
    }

    for (let i = 0; i < ordered.length; i++) {
      const comment = ordered[i]!.comment;
      const resolved = stream ? resolveAnchorOffset(stream, comment) : null;
      const card = document.createElement("article");
      card.className = "rv-card";
      card.dataset["commentId"] = comment.id;
      card.dataset["active"] = String(comment.id === activeCommentId);

      const meta = document.createElement("div");
      meta.className = "rv-card-meta";
      const metaLeft = document.createElement("div");
      metaLeft.className = "rv-card-meta-left";
      const idxSpan = document.createElement("span");
      idxSpan.className = "rv-card-index";
      idxSpan.textContent = `#${i + 1}`;
      metaLeft.append(idxSpan);
      if (comment.heading) {
        const headingSpan = document.createElement("span");
        headingSpan.textContent = comment.heading;
        metaLeft.append(headingSpan);
      }
      if (!resolved) {
        const badge = document.createElement("span");
        badge.className = "rv-badge-unanchored";
        badge.textContent = "位置未特定";
        metaLeft.append(badge);
      }
      meta.append(metaLeft);

      const quoteBtn = document.createElement("button");
      quoteBtn.type = "button";
      quoteBtn.className = "rv-quote-btn";
      quoteBtn.setAttribute("aria-label", `コメント ${i + 1} の該当箇所へ移動`);
      const quoteEl = document.createElement("blockquote");
      quoteEl.className = "rv-quote";
      quoteEl.textContent = comment.quote.exact;
      quoteBtn.append(quoteEl);
      quoteBtn.addEventListener("click", () => {
        activeCommentId = comment.id;
        syncHighlights();
        if (window.matchMedia("(max-width: 40rem)").matches) {
          closeDrawer();
        } else {
          renderDrawerBody();
        }
        if (stream && resolved) {
          scrollToRanges(buildRangesForOffset(stream, resolved));
        }
      });

      card.append(meta, quoteBtn);

      if (editingCommentId === comment.id) {
        const editForm = document.createElement("form");
        const editArea = document.createElement("textarea");
        editArea.className = "rv-textarea";
        editArea.rows = 3;
        editArea.value = comment.comment;
        editArea.setAttribute("aria-label", "コメントを編集");
        const row = document.createElement("div");
        row.className = "rv-row";
        const saveBtn = document.createElement("button");
        saveBtn.type = "submit";
        saveBtn.className = "rv-btn rv-btn-primary";
        saveBtn.textContent = "更新";
        const cancelEditBtn = document.createElement("button");
        cancelEditBtn.type = "button";
        cancelEditBtn.className = "rv-btn";
        cancelEditBtn.textContent = "キャンセル";
        row.append(saveBtn, cancelEditBtn);

        const commitEdit = () => {
          const nextText = editArea.value.trim();
          if (!nextText) {
            editArea.focus();
            return;
          }
          const nextComments = getCurrentComments().map((c) => (c.id === comment.id ? { ...c, comment: nextText } : c));
          const limitError = validateCandidateDraft(cloneDraftWithCurrentComments(nextComments));
          if (limitError) {
            setStatusNotice({ kind: "error", message: limitError });
            editArea.focus();
            return;
          }
          const page = draft.pages[config.pagePath];
          if (page) {
            page.comments = nextComments;
            store.save(draft);
          }
          editingCommentId = null;
          setStatusNotice(null);
          renderDrawerBody();
        };

        editForm.addEventListener("submit", (event) => {
          event.preventDefault();
          commitEdit();
        });
        editArea.addEventListener("keydown", (event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            commitEdit();
          }
        });
        cancelEditBtn.addEventListener("click", () => {
          editingCommentId = null;
          renderDrawerBody();
        });
        editForm.append(editArea, row);
        card.append(editForm);
        queueMicrotask(() => editArea.focus());
      } else {
        const textP = document.createElement("p");
        textP.className = "rv-comment-text";
        textP.textContent = comment.comment;

        const actions = document.createElement("div");
        actions.className = "rv-card-actions";
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "rv-btn-ghost";
        editBtn.textContent = "編集";
        editBtn.addEventListener("click", () => {
          editingCommentId = comment.id;
          renderDrawerBody();
        });
        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "rv-btn-ghost";
        deleteBtn.textContent = "削除";
        deleteBtn.addEventListener("click", () => {
          const page = draft.pages[config.pagePath];
          if (page) {
            page.comments = page.comments.filter((c) => c.id !== comment.id);
            if (page.comments.length === 0) {
              delete draft.pages[config.pagePath];
            }
            store.save(draft);
          }
          if (activeCommentId === comment.id) activeCommentId = null;
          syncHighlights();
          renderDrawerBody();
        });
        actions.append(editBtn, deleteBtn);
        meta.append(actions);
        card.append(textP);
      }

      drawerBody.append(card);
    }

    updateFooterControls();
  }

  async function postReviewAction(action: ReviewAction): Promise<void> {
    if (busy || terminalState) return;
    busy = true;
    statusNotice = null;
    updateFooterControls();
    try {
      const payload = buildPayloadFromDraft(draft, action);
      const response = await fetch("/__review/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Review-Token": config.sessionToken,
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        let message = `送信に失敗しました (HTTP ${response.status})`;
        try {
          const body: unknown = await response.json();
          if (isRecord(body) && typeof body["error"] === "string" && body["error"].length > 0) {
            message = `送信に失敗しました: ${body["error"]}`;
          }
        } catch {}
        statusNotice = { kind: "error", message };
        busy = false;
        renderDrawerBody();
        return;
      }
      store.clear();
      hideSelectionPopover();
      terminalState = {
        kind: "submitted",
        message:
          action === "approve"
            ? "修正なしで完了を送信しました。このタブを閉じてください。"
            : "レビューを送信しました。このタブを閉じてください。",
      };
      busy = false;
      syncHighlights();
      renderDrawerBody();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      statusNotice = { kind: "error", message: `通信エラー: ${detail}` };
      busy = false;
      renderDrawerBody();
    }
  }

  async function postCancel(): Promise<void> {
    if (busy || terminalState) return;
    busy = true;
    statusNotice = null;
    updateFooterControls();
    try {
      const response = await fetch("/__review/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Review-Token": config.sessionToken,
        },
        body: "{}",
      });
      if (!response.ok) {
        statusNotice = { kind: "error", message: `キャンセルに失敗しました (HTTP ${response.status})` };
        busy = false;
        renderDrawerBody();
        return;
      }
      store.clear();
      hideSelectionPopover();
      terminalState = {
        kind: "cancelled",
        message: "レビューをキャンセルしました。このタブを閉じてください。",
      };
      busy = false;
      syncHighlights();
      renderDrawerBody();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      statusNotice = { kind: "error", message: `通信エラー: ${detail}` };
      busy = false;
      renderDrawerBody();
    }
  }

  function startComposerFromAnchor(anchor: CapturedDomAnchor): void {
    pendingAnchor = anchor;
    editingCommentId = null;
    hideSelectionPopover();
    openDrawer();
    syncHighlights();
    renderDrawerBody();
  }

  function refreshSelectionPopover(): void {
    if (terminalState || !mainEl) return;
    if (!stream) stream = buildMainTextStream(mainEl);
    const anchor = captureSelectionAnchor(mainEl, stream, window.getSelection());
    if (anchor) {
      showSelectionPopover(anchor);
    } else {
      hideSelectionPopover();
    }
  }

  let selectionRaf = 0;
  const scheduleSelectionCheck = () => {
    if (selectionRaf !== 0) cancelAnimationFrame(selectionRaf);
    selectionRaf = requestAnimationFrame(() => {
      selectionRaf = 0;
      refreshSelectionPopover();
    });
  };

  // Capture selection on pointerdown before clicking shifts focus and collapses selection.
  addBtn.addEventListener(
    "pointerdown",
    (event) => {
      event.preventDefault();
      if (!mainEl) return;
      if (!stream) stream = buildMainTextStream(mainEl);
      const anchor = captureSelectionAnchor(mainEl, stream, window.getSelection()) ?? hoverAnchor;
      if (anchor) startComposerFromAnchor(anchor);
    },
    { signal },
  );

  addBtn.addEventListener(
    "click",
    (event) => {
      event.preventDefault();
      if (pendingAnchor) return;
      if (hoverAnchor) startComposerFromAnchor(hoverAnchor);
    },
    { signal },
  );

  launcher.addEventListener(
    "click",
    () => {
      if (isDrawerOpen()) closeDrawer();
      else {
        openDrawer();
        renderDrawerBody();
      }
    },
    { signal },
  );

  closeBtn.addEventListener("click", () => closeDrawer(), { signal });

  generalInput.addEventListener(
    "input",
    () => {
      const candidate: SessionDraft = { pages: draft.pages, generalComment: generalInput.value };
      const limitError = validateCandidateDraft(candidate);
      if (limitError) {
        generalInput.value = draft.generalComment;
        setStatusNotice({ kind: "error", message: limitError });
        return;
      }
      draft.generalComment = generalInput.value;
      store.save(draft);
      if (statusNotice?.kind === "error") {
        setStatusNotice(null);
      }
      updateFooterControls();
    },
    { signal },
  );

  window.addEventListener(
    "pageshow",
    (event) => {
      if (!event.persisted || terminalState) return;
      reloadFromStorage();
    },
    { signal },
  );

  submitBtn.addEventListener("click", () => void postReviewAction("submit"), { signal });
  approveBtn.addEventListener("click", () => void postReviewAction("approve"), { signal });
  cancelBtn.addEventListener("click", () => void postCancel(), { signal });

  document.addEventListener(
    "selectionchange",
    () => {
      const active = document.activeElement;
      if (active instanceof Node && root.contains(active)) return;
      scheduleSelectionCheck();
    },
    { signal },
  );

  document.addEventListener(
    "pointerup",
    (event) => {
      if (event.target instanceof Node && root.contains(event.target)) return;
      scheduleSelectionCheck();
    },
    { signal },
  );

  window.addEventListener("scroll", () => hideSelectionPopover(), { passive: true, signal });
  window.addEventListener("resize", () => hideSelectionPopover(), { passive: true, signal });

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.altKey && event.shiftKey && event.code === "KeyC") {
        event.preventDefault();
        if (terminalState) return;
        if (mainEl) {
          if (!stream) stream = buildMainTextStream(mainEl);
          const anchor = captureSelectionAnchor(mainEl, stream, window.getSelection());
          if (anchor) {
            startComposerFromAnchor(anchor);
            return;
          }
        }
        if (isDrawerOpen()) closeDrawer();
        else {
          openDrawer();
          renderDrawerBody();
        }
        return;
      }

      if (event.key === "Escape") {
        if (isSelectionPopoverOpen()) {
          event.preventDefault();
          hideSelectionPopover();
        } else if (pendingAnchor) {
          event.preventDefault();
          pendingAnchor = null;
          syncHighlights();
          renderDrawerBody();
        } else if (editingCommentId) {
          event.preventDefault();
          editingCommentId = null;
          renderDrawerBody();
        } else if (isDrawerOpen()) {
          event.preventDefault();
          closeDrawer();
        }
      }
    },
    { signal },
  );

  syncHighlights();
  renderDrawerBody();

  return () => {
    controller.abort();
    if (selectionRaf !== 0) cancelAnimationFrame(selectionRaf);
    if (supportsCssHighlights()) {
      CSS.highlights.delete(HIGHLIGHT_ALL);
      CSS.highlights.delete(HIGHLIGHT_ACTIVE);
    }
    root.remove();
  };
}

function bootstrap(): void {
  const win = window as CleanupWindow;
  win[CLEANUP_KEY]?.();
  const config = readConfig();
  if (!config) return;
  win[CLEANUP_KEY] = mountReviewOverlay(config);
}

bootstrap();
