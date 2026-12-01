"use strict";

const { Plugin, Modal, Notice, MarkdownView, PluginSettingTab, Setting, ItemView } = require("obsidian");

const VIEW_TYPE_HDH_OUTLINE = "hand-drawn-highlight-outline";

const STYLES = [
  { id: "highlight", label: "荧光笔" },
  { id: "underline", label: "下划线" },
  { id: "wave",      label: "波浪线" },
  { id: "double",    label: "双下划线" },
  { id: "box",       label: "方框" },
  { id: "circle",    label: "圆圈" },
  { id: "strike",    label: "删除线" },
  { id: "cross",     label: "划掉" }
];

const STYLE_MAP = Object.fromEntries(STYLES.map((s) => [s.id, s.label]));

const COLORS = [
  { id: "pink",   label: "樱花粉", hex: "#f783ac", ring: "#f06595" },
  { id: "yellow", label: "暖阳黄", hex: "#ffd43b", ring: "#fab005" },
  { id: "green",  label: "薄荷绿", hex: "#8ce99a", ring: "#40c057" },
  { id: "blue",   label: "天空蓝", hex: "#74c0fc", ring: "#4dabf7" },
  { id: "purple", label: "薰衣草", hex: "#b197fc", ring: "#9775fa" },
  { id: "orange", label: "活力橙", hex: "#ffa94d", ring: "#fd7e14" },
  { id: "red",    label: "珊瑚红", hex: "#ff8787", ring: "#fa5252" },
  { id: "cyan",   label: "湖水青", hex: "#66d9e8", ring: "#22b8cf" }
];

const COLOR_MAP = Object.fromEntries(COLORS.map((c) => [c.id, c]));

const DEFAULT_DATA = {
  lastStyle: "wave",
  lastColor: "purple",
  autoShowOnSelect: true,
  enableHoverPreview: true
};

const HDH_TAG_REGEX = /<mark\s+class="hdh"([^>]*)>([\s\S]*?)<\/mark>/gi;

function escapeAttr(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "&#10;");
}

function unescapeAttr(str) {
  return String(str || "")
    .replace(/&#10;/g, "\n")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function parseHdhAttrs(attrStr) {
  const styleMatch = attrStr.match(/data-hdh="([^"]+)"/i);
  const colorMatch = attrStr.match(/data-hdh-color="([^"]+)"/i);
  const noteMatch = attrStr.match(/data-hdh-note="([^"]*)"/i);
  return {
    style: styleMatch ? styleMatch[1] : "wave",
    color: colorMatch ? colorMatch[1] : "purple",
    note: noteMatch ? unescapeAttr(noteMatch[1]) : ""
  };
}

function stripHdhMarkup(text) {
  return text.replace(/<mark\s+class="hdh"[^>]*>([\s\S]*?)<\/mark>/gi, "$1");
}

function wrapHdhMarkup(text, style, color, note = "") {
  const clean = stripHdhMarkup(text);
  const trimmedNote = (note || "").trim();
  const noteAttr = trimmedNote ? ` data-hdh-note="${escapeAttr(trimmedNote)}"` : "";
  return `<mark class="hdh" data-hdh="${style}" data-hdh-color="${color}"${noteAttr}>${clean}</mark>`;
}

function hasHdhMarkup(text) {
  return /<mark\s+class="hdh"[^>]*>/i.test(text);
}

/**
 * 扫描整篇 Markdown，提取所有手绘标注及其所在章节标题、行号和同文本出现序号
 */
function extractAllMarks(content) {
  const lines = content.split(/\r?\n/);
  const lineStarts = [];
  let pos = 0;
  for (const line of lines) {
    lineStarts.push(pos);
    pos += line.length + 1;
  }

  // 预计算每行所属最近标题
  const lineHeadings = new Array(lines.length);
  let currentHeading = "";
  let inCodeBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^(```|~~~)/.test(trimmed)) inCodeBlock = !inCodeBlock;
    if (!inCodeBlock) {
      const hm = lines[i].match(/^#{1,6}\s+(.+)$/);
      if (hm) currentHeading = hm[1].trim();
    }
    lineHeadings[i] = currentHeading;
  }

  function offsetToLine(offset) {
    let lo = 0, hi = lineStarts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineStarts[mid] <= offset) lo = mid + 1;
      else hi = mid - 1;
    }
    return Math.max(0, hi);
  }

  const regex = new RegExp(HDH_TAG_REGEX.source, "gi");
  const items = [];
  const occMap = new Map();
  let match;
  while ((match = regex.exec(content)) !== null) {
    const attrs = parseHdhAttrs(match[1]);
    const inner = match[2];
    const cleanText = inner.trim();
    const key = `${attrs.style}||${attrs.color}||${cleanText}`;
    const occ = occMap.get(key) || 0;
    occMap.set(key, occ + 1);

    const line = offsetToLine(match.index);
    items.push({
      start: match.index,
      end: match.index + match[0].length,
      line,
      heading: lineHeadings[line] || "正文",
      text: cleanText,
      inner,
      style: attrs.style,
      color: attrs.color,
      note: attrs.note,
      occurrenceIndex: occ
    });
  }
  return items;
}

function findMarkOccurrence(content, style, color, text, occurrenceIndex) {
  const regex = new RegExp(HDH_TAG_REGEX.source, "gi");
  let match;
  let count = 0;
  const targetText = text.trim();
  while ((match = regex.exec(content)) !== null) {
    const attrs = parseHdhAttrs(match[1]);
    const inner = match[2];
    if (attrs.style === style && attrs.color === color && inner.trim() === targetText) {
      if (count === occurrenceIndex) {
        return {
          start: match.index,
          end: match.index + match[0].length,
          raw: match[0],
          inner,
          ...attrs
        };
      }
      count++;
    }
  }
  return null;
}

async function copyPlainText(text) {
  const clean = stripHdhMarkup(text);
  try {
    await navigator.clipboard.writeText(clean);
    new Notice("已复制纯文本");
  } catch {
    new Notice("复制失败，请检查剪贴板权限");
  }
}

async function copyQuoteBlock(text, note, sourceBasename) {
  const clean = stripHdhMarkup(text).trim().replace(/\r?\n/g, "\n> ");
  const parts = [`> ${clean}`];
  const meta = [];
  if (sourceBasename) meta.push(`[[${sourceBasename}]]`);
  if (note && note.trim()) meta.push(`💭 ${note.trim().replace(/\r?\n/g, " ")}`);
  if (meta.length) parts.push(`> —— ${meta.join(" · ")}`);

  try {
    await navigator.clipboard.writeText(parts.join("\n"));
    new Notice("已复制 Markdown 引用块");
  } catch {
    new Notice("复制失败，请检查剪贴板权限");
  }
}

async function compressImageBlobToWebp(blob) {
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    const webpBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    bitmap.close();
    if (webpBlob && webpBlob.size > 0) {
      return { buffer: await webpBlob.arrayBuffer(), ext: "webp" };
    }
  } catch { /* fallback to original */ }
  const ext = (blob.type && blob.type.split("/")[1]) ? blob.type.split("/")[1].replace("jpeg", "jpg") : "png";
  return { buffer: await blob.arrayBuffer(), ext };
}

async function savePastedImageToVault(app, blob) {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  // 自动读取用户 Obsidian 原生附件目录设置，完全不硬编码特定库路径
  const configured = (app.vault.getConfig && app.vault.getConfig("attachmentFolderPath")) || "";
  const baseDir = (configured && configured !== "/" && !configured.startsWith("./"))
    ? configured.replace(/\/+$/, "")
    : "";
  const folder = baseDir ? `${baseDir}/${yyyy}/${mm}` : `${yyyy}/${mm}`;
  const parts = folder.split("/").filter(Boolean);
  let cur = "";
  for (const p of parts) {
    cur = cur ? `${cur}/${p}` : p;
    if (!app.vault.getAbstractFileByPath(cur)) {
      try { await app.vault.createFolder(cur); } catch { /* already exists */ }
    }
  }
  const { buffer, ext } = await compressImageBlobToWebp(blob);
  const stamp = `${yyyy}${mm}${String(now.getDate()).padStart(2, "0")}${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}${String(now.getMilliseconds()).padStart(3, "0")}`;
  const filename = `hdh-${stamp}.${ext}`;
  const fullPath = folder ? `${folder}/${filename}` : filename;
  await app.vault.createBinary(fullPath, buffer);
  return filename;
}

function renderRichNoteContent(app, container, text, sourcePath) {
  container.empty();
  const regex = /!\[\[([^\]]+)\]\]/g;
  let lastIndex = 0;
  let match;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const segment = text.slice(lastIndex, match.index).trim();
      if (segment) container.createDiv({ cls: "hdh-feishu-text-seg", text: segment });
    }
    const rawTarget = match[1].split("|")[0].trim();
    const imgFile = app.metadataCache.getFirstLinkpathDest(rawTarget, sourcePath || "");
    if (imgFile) {
      const imgWrap = container.createDiv({ cls: "hdh-feishu-img-wrap" });
      const img = imgWrap.createEl("img", {
        cls: "hdh-feishu-img",
        attr: { src: app.vault.getResourcePath(imgFile), alt: rawTarget }
      });
      img.addEventListener("click", (evt) => {
        evt.stopPropagation();
        const overlay = document.body.createDiv({ cls: "hdh-img-lightbox" });
        overlay.createEl("img", { attr: { src: img.src } });
        overlay.addEventListener("click", () => overlay.remove());
      });
    } else {
      container.createDiv({ cls: "hdh-feishu-text-seg", text: match[0] });
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    const rest = text.slice(lastIndex).trim();
    if (rest) container.createDiv({ cls: "hdh-feishu-text-seg", text: rest });
  }
}

function renderNoteThread(app, container, note, sourcePath) {
  container.empty();
  const replies = String(note || "").split(/\n---\n/).map((s) => s.trim()).filter(Boolean);
  replies.forEach((replyText) => {
    const entry = container.createDiv({ cls: "hdh-rich-entry" });
    renderRichNoteContent(app, entry, replyText, sourcePath);
  });
}

/* ==========================================================
   右侧边栏：飞书风格批注栏（仅显示有批注的条目，不显示纯划线）
   ========================================================== */
class HandDrawnOutlineView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.currentFile = null;
  }

  getViewType() {
    return VIEW_TYPE_HDH_OUTLINE;
  }

  getDisplayText() {
    return "批注";
  }

  getIcon() {
    return "message-square-text";
  }

  async onOpen() {
    this.containerEl.addClass("hdh-sidebar-container");
    await this.refresh();
  }

  async refresh() {
    const container = this.containerEl.children[1];
    if (!container) return;
    container.empty();

    const activeView = this.plugin.getBestMarkdownView();
    const file = activeView?.file || this.app.workspace.getActiveFile();
    this.currentFile = file;

    if (!file || file.extension !== "md") {
      container.createDiv({ cls: "hdh-side-empty", text: "打开一篇文档即可在此查看批注。" });
      return;
    }

    const content = activeView && activeView.file?.path === file.path && activeView.getMode() === "source" && activeView.editor
      ? activeView.editor.getValue()
      : await this.app.vault.cachedRead(file);

    // 仅展示含批注的条目，纯手绘划线不在侧边栏显示
    const commentedMarks = extractAllMarks(content).filter((m) => m.note && m.note.trim());

    const header = container.createDiv({ cls: "hdh-feishu-header" });
    header.createSpan({ cls: "hdh-feishu-header-title", text: "批注" });
    if (commentedMarks.length > 0) {
      header.createSpan({ cls: "hdh-feishu-header-count", text: String(commentedMarks.length) });
    }

    if (commentedMarks.length === 0) {
      container.createDiv({
        cls: "hdh-side-empty",
        text: "当前文档暂无批注\n划选文字后点「批注」即可添加"
      });
      return;
    }

    const listEl = container.createDiv({ cls: "hdh-feishu-list" });
    for (const item of commentedMarks) {
      const colorInfo = COLOR_MAP[item.color] || COLOR_MAP.purple;
      const card = listEl.createDiv({ cls: "hdh-feishu-card" });
      card.style.setProperty("--card-c", colorInfo.ring);

      // 1. 飞书风格顶部引用条：| 原文摘录 + 悬停操作
      const quoteRow = card.createDiv({ cls: "hdh-feishu-quote-row" });
      const quoteText = quoteRow.createDiv({ cls: "hdh-feishu-quote", text: item.text });
      quoteText.setAttr("title", "点击跳转回正文");
      quoteText.addEventListener("click", () => {
        this.plugin.jumpToMark(file, item);
      });

      const ops = quoteRow.createDiv({ cls: "hdh-feishu-ops" });
      const quoteBtn = ops.createEl("button", {
        cls: "hdh-feishu-op-btn",
        text: "引用",
        attr: { type: "button", title: "复制 Markdown 引用块" }
      });
      quoteBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        copyQuoteBlock(item.text, item.note.replace(/\n---\n/g, "；"), file.basename);
      });

      const delBtn = ops.createEl("button", {
        cls: "hdh-feishu-op-btn is-danger",
        text: "删",
        attr: { type: "button", title: "仅删除批注（保留正文划线）" }
      });
      delBtn.addEventListener("click", async (evt) => {
        evt.stopPropagation();
        await this.plugin.updateMarkNoteFromSidebar(file, item, "");
      });

      // 2. 飞书风格评论列表（支持多条追评，用 \n---\n 分隔）
      const replies = item.note.split(/\n---\n/).map((s) => s.trim()).filter(Boolean);
      const threadEl = card.createDiv({ cls: "hdh-feishu-thread" });

      replies.forEach((replyText, idx) => {
        const entry = threadEl.createDiv({ cls: "hdh-feishu-entry" });
        const body = entry.createDiv({ cls: "hdh-feishu-body" });
        renderRichNoteContent(this.app, body, replyText, file.path);
        body.setAttr("title", "点击编辑此条批注");

        // 点击单条批注支持原地修改
        body.addEventListener("click", (evt) => {
          evt.stopPropagation();
          if (entry.querySelector("textarea")) return;
          body.style.display = "none";
          const editorWrap = entry.createDiv({ cls: "hdh-feishu-inline-edit" });
          const ta = editorWrap.createEl("textarea", {
            cls: "hdh-feishu-input",
            attr: { rows: "2" }
          });
          ta.value = replyText;
          ta.focus();

          const commit = async () => {
            const val = ta.value.trim();
            const nextReplies = [...replies];
            if (val) nextReplies[idx] = val;
            else nextReplies.splice(idx, 1);
            await this.plugin.updateMarkNoteFromSidebar(file, item, nextReplies.join("\n---\n"));
          };

          ta.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
              editorWrap.remove();
              body.style.display = "";
            } else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              commit();
            }
          });
          ta.addEventListener("blur", () => {
            if (ta.value.trim() !== replyText) commit();
            else {
              editorWrap.remove();
              body.style.display = "";
            }
          });
        });
      });

      // 3. 飞书风格底部「回复」极简输入框（支持直接 Ctrl+V 粘贴图片！）
      const replyBox = card.createDiv({ cls: "hdh-feishu-reply-box" });
      const replyInput = replyBox.createEl("input", {
        cls: "hdh-feishu-reply-input",
        attr: { type: "text", placeholder: "回复" }
      });
      replyInput.addEventListener("click", (evt) => evt.stopPropagation());
      replyInput.addEventListener("paste", async (evt) => {
        const items = evt.clipboardData?.items;
        if (!items) return;
        for (const it of Array.from(items)) {
          if (it.type && it.type.startsWith("image/")) {
            evt.preventDefault();
            const blob = it.getAsFile();
            if (!blob) return;
            try {
              const filename = await savePastedImageToVault(this.app, blob);
              const prefix = replyInput.value.trim();
              const entryVal = prefix ? `${prefix}\n![[${filename}]]` : `![[${filename}]]`;
              replyInput.value = "";
              const nextNote = [...replies, entryVal].join("\n---\n");
              await this.plugin.updateMarkNoteFromSidebar(file, item, nextNote);
              new Notice("已粘贴图片到批注");
            } catch (err) {
              new Notice(`图片保存失败：${err.message}`);
            }
            return;
          }
        }
      });
      replyInput.addEventListener("keydown", async (evt) => {
        if (evt.key === "Enter" && !evt.shiftKey) {
          evt.preventDefault();
          const val = replyInput.value.trim();
          if (!val) return;
          const nextNote = [...replies, val].join("\n---\n");
          replyInput.value = "";
          await this.plugin.updateMarkNoteFromSidebar(file, item, nextNote);
        }
      });
    }
  }
}

class HandDrawnModal extends Modal {
  constructor(app, plugin, editor, selection) {
    super(app);
    this.plugin = plugin;
    this.editor = editor;
    this.rawSelection = selection;
    this.cleanText = stripHdhMarkup(selection).trim();

    const attrs = parseHdhAttrs(selection);
    this.selectedStyle = hasHdhMarkup(selection) ? attrs.style : plugin.settings.lastStyle;
    this.selectedColor = hasHdhMarkup(selection) ? attrs.color : plugin.settings.lastColor;
    this.noteText = hasHdhMarkup(selection) ? attrs.note : "";
  }

  onOpen() {
    this.containerEl.addClass("hdh-modal");
    const { contentEl } = this;
    contentEl.empty();

    const header = contentEl.createDiv({ cls: "hdh-header" });
    header.createSpan({ cls: "hdh-title", text: "手绘高亮" });

    const previewBox = contentEl.createDiv({ cls: "hdh-preview-box" });
    const previewText = this.cleanText
      ? (this.cleanText.length > 24 ? this.cleanText.slice(0, 24) + "…" : this.cleanText)
      : "手绘标注预览";
    this.previewMark = previewBox.createSpan({
      cls: "hdh-preview-mark",
      text: previewText
    });

    const grid = contentEl.createDiv({ cls: "hdh-style-grid" });
    this.styleButtons = new Map();
    for (const s of STYLES) {
      const btn = grid.createEl("button", { cls: "hdh-style-btn", attr: { type: "button" } });
      const sample = btn.createSpan({ cls: "hdh-style-sample hdh-preview-mark", text: "文A" });
      sample.dataset.hdh = s.id;
      btn.createSpan({ cls: "hdh-style-label", text: s.label });

      btn.addEventListener("click", () => {
        this.selectedStyle = s.id;
        this.renderState();
      });
      btn.addEventListener("dblclick", () => {
        this.selectedStyle = s.id;
        this.applyAndClose();
      });
      this.styleButtons.set(s.id, { btn, sample });
    }

    const colorRow = contentEl.createDiv({ cls: "hdh-color-row" });
    this.colorButtons = new Map();
    for (const c of COLORS) {
      const dot = colorRow.createEl("button", {
        cls: "hdh-color-dot",
        attr: { type: "button", "aria-label": c.label, title: c.label }
      });
      dot.style.backgroundColor = c.hex;
      dot.style.setProperty("--dot-ring", c.ring);
      dot.addEventListener("click", () => {
        this.selectedColor = c.id;
        this.renderState();
      });
      this.colorButtons.set(c.id, dot);
    }

    const noteWrap = contentEl.createDiv({ cls: "hdh-modal-note-wrap" });
    this.noteInput = noteWrap.createEl("textarea", {
      cls: "hdh-note-textarea",
      attr: { rows: "2", placeholder: "写下你的想法 / 批注（可选，Ctrl+Enter 保存）" }
    });
    this.noteInput.value = this.noteText;
    this.noteInput.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" && (evt.ctrlKey || evt.metaKey)) {
        evt.preventDefault();
        this.applyAndClose();
      }
    });

    const footer = contentEl.createDiv({ cls: "hdh-footer" });
    const clearBtn = footer.createEl("button", {
      cls: "hdh-btn-clear",
      text: "清除标注",
      attr: { type: "button" }
    });
    clearBtn.addEventListener("click", () => {
      this.editor.replaceSelection(stripHdhMarkup(this.rawSelection));
      this.editor.blur();
      this.plugin.scheduleRefreshOutline();
      this.close();
    });

    const applyBtn = footer.createEl("button", {
      cls: "hdh-btn-apply",
      text: "应用标注",
      attr: { type: "button" }
    });
    applyBtn.addEventListener("click", () => this.applyAndClose());

    this.renderState();
  }

  renderState() {
    this.previewMark.dataset.hdh = this.selectedStyle;
    this.previewMark.dataset.hdhColor = this.selectedColor;

    for (const [id, { btn, sample }] of this.styleButtons.entries()) {
      btn.toggleClass("is-active", id === this.selectedStyle);
      sample.dataset.hdhColor = this.selectedColor;
    }
    for (const [id, dot] of this.colorButtons.entries()) {
      dot.toggleClass("is-active", id === this.selectedColor);
    }
  }

  async applyAndClose() {
    if (!this.rawSelection) {
      new Notice("请先选中需要标注的文字");
      this.close();
      return;
    }
    this.plugin.settings.lastStyle = this.selectedStyle;
    this.plugin.settings.lastColor = this.selectedColor;
    await this.plugin.saveSettings();

    const noteVal = this.noteInput ? this.noteInput.value : "";
    const wrapped = wrapHdhMarkup(this.rawSelection, this.selectedStyle, this.selectedColor, noteVal);
    this.editor.replaceSelection(wrapped);
    this.editor.blur();
    this.plugin.scheduleRefreshOutline();
    this.close();
  }

  onClose() {
    this.contentEl.empty();
  }
}

class HandDrawnSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName("手绘高亮标注设置").setHeading();

    new Setting(containerEl)
      .setName("选中文字时自动弹出悬浮笔法条")
      .setDesc("在编辑/实时预览模式下划选文字后，自动弹出 8 笔法、8 色、批注、复制与引用快捷条。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoShowOnSelect)
          .onChange(async (val) => {
            this.plugin.settings.autoShowOnSelect = val;
            await this.plugin.saveSettings();
            if (!val) this.plugin.hideFloatingBar();
          })
      );

    new Setting(containerEl)
      .setName("鼠标悬停预览批注")
      .setDesc("鼠标悬停在带批注角标的手绘标注上时，自动浮出迷你气泡预览批注内容。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableHoverPreview)
          .onChange(async (val) => {
            this.plugin.settings.enableHoverPreview = val;
            await this.plugin.saveSettings();
            if (!val) this.plugin.hideHoverTooltip();
          })
      );
  }
}

class HandDrawnHighlightPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_DATA, await this.loadData());
    this.floatingEl = null;
    this.hoverEl = null;
    this.showTimer = null;
    this.hoverTimer = null;
    this.refreshTimer = null;
    this.activeEditor = null;
    this.activeSourceFile = null;
    this.activeSelectionSnapshot = "";
    this.activeSelectionFrom = null;
    this.activeSelectionTo = null;
    this.activeMarkTarget = null;
    this.noteEditorOpen = false;
    this.lastMarkdownView = null;
    this.lastMousePos = null;

    this.registerView(VIEW_TYPE_HDH_OUTLINE, (leaf) => new HandDrawnOutlineView(leaf, this));
    this.addSettingTab(new HandDrawnSettingTab(this.app, this));
    this.createFloatingBar();
    this.createHoverTooltip();

    // 默认在右侧边栏自动打开「手绘批注大纲」
    this.app.workspace.onLayoutReady(() => {
      this.ensureOutlineViewOpen();
    });

    this.addCommand({
      id: "open-hand-drawn-outline",
      name: "打开右侧手绘批注大纲",
      callback: () => this.activateOutlineView()
    });

    this.addCommand({
      id: "open-hand-drawn-picker",
      name: "打开手绘标注面板",
      editorCallback: (editor) => {
        this.hideFloatingBar();
        this.openPicker(editor);
      }
    });

    this.addCommand({
      id: "quick-apply-last-style",
      name: "使用上次笔法快速标注",
      editorCallback: (editor) => {
        const sel = editor.getSelection();
        if (!sel) {
          new Notice("请先选中需要标注的文字");
          return;
        }
        editor.replaceSelection(wrapHdhMarkup(sel, this.settings.lastStyle, this.settings.lastColor));
        editor.blur();
        this.hideFloatingBar();
        this.scheduleRefreshOutline();
      }
    });

    this.addCommand({
      id: "clear-hand-drawn-highlight",
      name: "清除选中文字的手绘标注",
      editorCallback: (editor) => {
        const sel = editor.getSelection();
        if (!sel) {
          new Notice("请先选中包含标注的文字");
          return;
        }
        editor.replaceSelection(stripHdhMarkup(sel));
        editor.blur();
        this.hideFloatingBar();
        this.scheduleRefreshOutline();
      }
    });

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        const sel = editor.getSelection();
        if (!sel || !sel.trim()) return;
        menu.addItem((item) => {
          item
            .setTitle("✏️ 手绘标注...")
            .setIcon("highlighter")
            .onClick(() => {
              this.hideFloatingBar();
              this.openPicker(editor);
            });
        });
      })
    );

    // 监听文档切换与编辑，实时刷新右侧批注大纲
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf?.view instanceof MarkdownView) {
          this.lastMarkdownView = leaf.view;
          this.scheduleRefreshOutline();
        }
      })
    );

    this.registerEvent(
      this.app.workspace.on("editor-change", () => {
        this.scheduleRefreshOutline();
      })
    );

    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (this.lastMarkdownView?.file?.path === file.path) {
          this.scheduleRefreshOutline();
        }
      })
    );

    // 悬停预览批注（mouseover / mouseout）
    this.registerDomEvent(document, "mouseover", (evt) => {
      if (!this.settings.enableHoverPreview) return;
      if (this.floatingEl && this.floatingEl.hasClass("is-visible")) return;
      const markEl = evt.target?.closest?.("mark.hdh");
      if (!markEl) return;
      const note = (markEl.dataset.hdhNote || "").trim();
      if (!note) return;
      if (this.floatingEl && this.floatingEl.contains(markEl)) return;

      if (this.hoverTimer) window.clearTimeout(this.hoverTimer);
      this.hoverTimer = window.setTimeout(() => {
        if (this.floatingEl && this.floatingEl.hasClass("is-visible")) return;
        this.showHoverTooltip(markEl, note);
      }, 220);
    });

    this.registerDomEvent(document, "mouseout", (evt) => {
      const markEl = evt.target?.closest?.("mark.hdh");
      if (!markEl) return;
      if (evt.relatedTarget && markEl.contains(evt.relatedTarget)) return;
      if (this.hoverTimer) window.clearTimeout(this.hoverTimer);
      this.hideHoverTooltip();
    });

    // mousedown 只负责关闭旧弹窗/悬停气泡，不阻止任何划选动作
    this.registerDomEvent(document, "mousedown", (evt) => {
      this.hideHoverTooltip();
      if (this.floatingEl && this.floatingEl.contains(evt.target)) return;
      this.hideFloatingBar();
    }, true);

    // 单击已有标注（阅读模式 & 实时预览通用，仅在未划选文字时触发）
    this.registerDomEvent(document, "click", (evt) => {
      if (this.floatingEl && this.floatingEl.contains(evt.target)) return;
      const markEl = evt.target?.closest?.("mark.hdh");
      if (!markEl || evt.button !== 0 || evt.altKey || evt.ctrlKey || evt.metaKey) return;

      const domSel = window.getSelection();
      if (domSel && !domSel.isCollapsed && domSel.toString().trim().length > 0) return;

      const view = this.findMarkdownViewForElement(markEl) || this.getBestMarkdownView();
      if (!view || !view.file || !view.contentEl.contains(markEl)) return;

      evt.preventDefault();
      evt.stopPropagation();
      if (view.getMode() === "source" && view.editor) {
        view.editor.blur();
      }
      this.openFloatingForExistingMark(view, markEl);
    }, true);

    this.registerDomEvent(document, "mouseup", (evt) => {
      if (this.floatingEl && this.floatingEl.contains(evt.target)) return;
      this.lastMousePos = { x: evt.clientX, y: evt.clientY };
      this.scheduleCheckSelection();
    });

    this.registerDomEvent(document, "keyup", (evt) => {
      if (evt.key === "Escape") {
        this.hideFloatingBar();
        this.hideHoverTooltip();
        return;
      }
      if (this.noteEditorOpen) return;
      if (evt.shiftKey || evt.key.startsWith("Arrow")) {
        this.scheduleCheckSelection();
      }
    });

    // 只在正文滚动容器滚动时关闭悬浮条，避免侧边栏刷新误触发隐藏
    this.registerDomEvent(document, "scroll", (evt) => {
      this.hideHoverTooltip();
      if (this.floatingEl && this.floatingEl.contains(evt.target)) return;
      const target = evt.target;
      if (target instanceof Element && (target.matches(".cm-scroller, .markdown-preview-view") || target.closest(".cm-scroller, .markdown-preview-view"))) {
        this.hideFloatingBar();
      }
    }, true);
  }

  onunload() {
    if (this.showTimer) window.clearTimeout(this.showTimer);
    if (this.hoverTimer) window.clearTimeout(this.hoverTimer);
    if (this.refreshTimer) window.clearTimeout(this.refreshTimer);
    if (this.floatingEl) this.floatingEl.remove();
    if (this.hoverEl) this.hoverEl.remove();
    this.floatingEl = null;
    this.hoverEl = null;
  }

  findMarkdownViewForElement(el) {
    if (!el) return null;
    const leaves = this.app.workspace.getLeavesOfType("markdown");
    for (const leaf of leaves) {
      if (leaf.view instanceof MarkdownView && leaf.view.contentEl.contains(el)) {
        this.lastMarkdownView = leaf.view;
        return leaf.view;
      }
    }
    return null;
  }

  getBestMarkdownView() {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (active) {
      this.lastMarkdownView = active;
      return active;
    }
    if (this.lastMarkdownView && this.lastMarkdownView.leaf?.view === this.lastMarkdownView) {
      return this.lastMarkdownView;
    }
    const first = this.app.workspace.getLeavesOfType("markdown")[0];
    if (first?.view instanceof MarkdownView) {
      this.lastMarkdownView = first.view;
      return first.view;
    }
    return null;
  }

  async ensureOutlineViewOpen() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_HDH_OUTLINE)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE_HDH_OUTLINE, active: false });
    }
    workspace.revealLeaf(leaf);
    if (leaf.view instanceof HandDrawnOutlineView) {
      await leaf.view.refresh();
    }
  }

  async activateOutlineView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_HDH_OUTLINE)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE_HDH_OUTLINE, active: true });
    }
    workspace.revealLeaf(leaf);
    if (leaf.view instanceof HandDrawnOutlineView) {
      await leaf.view.refresh();
    }
  }

  scheduleRefreshOutline() {
    if (this.refreshTimer) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_HDH_OUTLINE);
      for (const leaf of leaves) {
        if (leaf.view instanceof HandDrawnOutlineView) {
          leaf.view.refresh();
        }
      }
    }, 260);
  }

  async updateMarkNoteFromSidebar(file, item, newNote) {
    const view = this.getBestMarkdownView();
    if (view && view.file?.path === file.path && view.getMode() === "source" && view.editor) {
      const content = view.editor.getValue();
      const found = findMarkOccurrence(content, item.style, item.color, item.text, item.occurrenceIndex);
      if (found) {
        const replacement = wrapHdhMarkup(found.inner, item.style, item.color, newNote);
        view.editor.replaceRange(
          replacement,
          view.editor.offsetToPos(found.start),
          view.editor.offsetToPos(found.end)
        );
      }
    } else if (file) {
      await this.app.vault.process(file, (content) => {
        const found = findMarkOccurrence(content, item.style, item.color, item.text, item.occurrenceIndex);
        if (!found) return content;
        const replacement = wrapHdhMarkup(found.inner, item.style, item.color, newNote);
        return content.slice(0, found.start) + replacement + content.slice(found.end);
      });
    }
    this.scheduleRefreshOutline();
  }

  async jumpToMark(file, item) {
    let view = this.getBestMarkdownView();
    if (!view || view.file?.path !== file.path) {
      const leaf = this.app.workspace.getLeaf(false);
      await leaf.openFile(file);
      view = leaf.view instanceof MarkdownView ? leaf.view : null;
    }
    if (!view) return;

    this.app.workspace.setActiveLeaf(view.leaf, { focus: false });

    if (view.getMode() === "source" && view.editor) {
      const pos = { line: item.line, ch: 0 };
      view.editor.scrollIntoView({ from: pos, to: pos }, true);
      // 同步高亮对应 DOM 节点（如在视口内）
      window.setTimeout(() => this.flashMarkInView(view, item), 120);
    } else {
      // 阅读模式直接查找对应 mark.hdh 滚到视口中央并闪烁
      this.flashMarkInView(view, item, true);
    }
  }

  flashMarkInView(view, item, scroll = false) {
    const root = view.getMode() === "preview"
      ? view.contentEl.querySelector(".markdown-preview-view") || view.contentEl
      : view.contentEl.querySelector(".markdown-source-view") || view.contentEl;
    const allMarks = Array.from(root.querySelectorAll("mark.hdh"));
    let count = 0;
    for (const el of allMarks) {
      if (
        (el.dataset.hdh || "wave") === item.style &&
        (el.dataset.hdhColor || "purple") === item.color &&
        (el.textContent || "").trim() === item.text
      ) {
        if (count === item.occurrenceIndex) {
          if (scroll) el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.addClass("hdh-flash");
          window.setTimeout(() => el.removeClass("hdh-flash"), 1200);
          return;
        }
        count++;
      }
    }
  }

  createHoverTooltip() {
    const tip = document.body.createDiv({ cls: "hdh-hover-tip" });
    this.hoverEl = tip;
  }

  showHoverTooltip(markEl, note) {
    if (!this.hoverEl) return;
    const view = this.findMarkdownViewForElement(markEl) || this.getBestMarkdownView();
    const sourcePath = view?.file?.path || "";
    renderNoteThread(this.app, this.hoverEl, note, sourcePath);
    this.hoverEl.addClass("is-visible");

    const rect = markEl.getBoundingClientRect();
    const tipRect = this.hoverEl.getBoundingClientRect();
    const margin = 10;

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - tipRect.width - margin));

    let top = rect.top - tipRect.height - 8;
    if (top < margin) top = rect.bottom + 8;

    this.hoverEl.style.left = `${Math.round(left)}px`;
    this.hoverEl.style.top = `${Math.round(top)}px`;
  }

  hideHoverTooltip() {
    if (this.hoverEl) this.hoverEl.removeClass("is-visible");
  }

  createFloatingBar() {
    const bar = document.body.createDiv({ cls: "hdh-float-bar" });
    bar.addEventListener("mousedown", (e) => {
      if (!e.target.closest("textarea, input")) {
        e.preventDefault();
      }
    });

    const styleRow = bar.createDiv({ cls: "hdh-float-styles" });
    this.floatStyleSamples = new Map();
    for (const s of STYLES) {
      const btn = styleRow.createEl("button", {
        cls: "hdh-float-style-btn",
        attr: { type: "button", title: `${s.label}（点击直接应用）` }
      });
      const sample = btn.createSpan({ cls: "hdh-preview-mark hdh-float-sample", text: "文" });
      sample.dataset.hdh = s.id;
      btn.createSpan({ cls: "hdh-float-label", text: s.label });

      btn.addEventListener("click", async () => {
        if (this.activeMarkTarget) {
          await this.updateExistingMark(s.id, this.activeMarkTarget.color, this.activeMarkTarget.note);
          return;
        }
        await this.applyToActiveSelection(s.id, this.settings.lastColor, null);
      });
      this.floatStyleSamples.set(s.id, { btn, sample });
    }

    const bottomRow = bar.createDiv({ cls: "hdh-float-bottom" });
    const colorWrap = bottomRow.createDiv({ cls: "hdh-float-colors" });
    this.floatColorDots = new Map();
    for (const c of COLORS) {
      const dot = colorWrap.createEl("button", {
        cls: "hdh-float-dot",
        attr: { type: "button", title: c.label }
      });
      dot.style.backgroundColor = c.hex;
      dot.style.setProperty("--dot-ring", c.ring);
      dot.addEventListener("click", async () => {
        if (this.activeMarkTarget) {
          await this.updateExistingMark(this.activeMarkTarget.style, c.id, this.activeMarkTarget.note);
          return;
        }
        this.settings.lastColor = c.id;
        await this.saveSettings();
        this.syncFloatingVisuals(this.settings.lastStyle, this.settings.lastColor);
      });
      this.floatColorDots.set(c.id, dot);
    }

    const actions = bottomRow.createDiv({ cls: "hdh-float-actions" });

    this.floatCopyBtn = actions.createEl("button", {
      cls: "hdh-float-action-btn",
      text: "复制",
      attr: { type: "button", title: "复制纯文本" }
    });
    this.floatCopyBtn.addEventListener("click", async () => {
      const text = this.activeMarkTarget
        ? this.activeMarkTarget.text
        : this.activeSelectionSnapshot || "";
      if (text) await copyPlainText(text);
      this.hideFloatingBar();
    });

    this.floatQuoteBtn = actions.createEl("button", {
      cls: "hdh-float-action-btn",
      text: "引用",
      attr: { type: "button", title: "复制为 Markdown 引用块（含来源双链与批注）" }
    });
    this.floatQuoteBtn.addEventListener("click", async () => {
      const text = this.activeMarkTarget
        ? this.activeMarkTarget.text
        : this.activeSelectionSnapshot || "";
      const note = this.activeMarkTarget
        ? this.activeMarkTarget.note
        : (hasHdhMarkup(this.activeSelectionSnapshot) ? parseHdhAttrs(this.activeSelectionSnapshot).note : "");
      const file = this.activeMarkTarget?.file || this.activeSourceFile;
      if (text) await copyQuoteBlock(text, note, file?.basename || "");
      this.hideFloatingBar();
    });

    this.floatNoteBtn = actions.createEl("button", {
      cls: "hdh-float-action-btn is-accent",
      text: "批注",
      attr: { type: "button", title: "添加或编辑想法批注" }
    });
    this.floatNoteBtn.addEventListener("click", () => {
      this.toggleNoteEditor(true);
    });

    this.floatClearBtn = actions.createEl("button", {
      cls: "hdh-float-action-btn is-danger",
      text: "清除",
      attr: { type: "button", title: "删除这条手绘标注" }
    });
    this.floatClearBtn.addEventListener("click", async () => {
      if (this.activeMarkTarget) {
        await this.removeExistingMark();
        return;
      }
      if (this.activeEditor && this.activeSelectionFrom && this.activeSelectionTo) {
        this.activeEditor.replaceRange(
          stripHdhMarkup(this.activeSelectionSnapshot),
          this.activeSelectionFrom,
          this.activeSelectionTo
        );
        this.activeEditor.blur();
        this.scheduleRefreshOutline();
      }
      this.hideFloatingBar();
    });

    this.floatNoteDisplay = bar.createDiv({ cls: "hdh-float-note-display" });
    this.floatNoteDisplayText = this.floatNoteDisplay.createDiv({ cls: "hdh-float-note-text" });
    this.floatNoteDisplay.addEventListener("click", () => this.toggleNoteEditor(true));

    this.floatNoteEditor = bar.createDiv({ cls: "hdh-float-note-editor" });
    this.floatNoteTextarea = this.floatNoteEditor.createEl("textarea", {
      cls: "hdh-note-textarea",
      attr: { rows: "2", placeholder: "写下想法 / 批注（Ctrl+Enter 保存）" }
    });
    this.floatNoteTextarea.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") {
        evt.preventDefault();
        this.hideFloatingBar();
      } else if (evt.key === "Enter" && (evt.ctrlKey || evt.metaKey)) {
        evt.preventDefault();
        this.saveInlineNote();
      }
    });

    const noteFooter = this.floatNoteEditor.createDiv({ cls: "hdh-float-note-footer" });
    const cancelNoteBtn = noteFooter.createEl("button", {
      cls: "hdh-float-action-btn",
      text: "取消",
      attr: { type: "button" }
    });
    cancelNoteBtn.addEventListener("click", () => this.toggleNoteEditor(false));

    const saveNoteBtn = noteFooter.createEl("button", {
      cls: "hdh-float-action-btn is-primary",
      text: "保存批注",
      attr: { type: "button" }
    });
    saveNoteBtn.addEventListener("click", () => this.saveInlineNote());

    this.floatingEl = bar;
    this.syncFloatingVisuals(this.settings.lastStyle, this.settings.lastColor);
  }

  toggleNoteEditor(open) {
    this.noteEditorOpen = open;
    if (open) {
      const existingNote = this.activeMarkTarget
        ? (this.activeMarkTarget.note || "")
        : (hasHdhMarkup(this.activeSelectionSnapshot) ? parseHdhAttrs(this.activeSelectionSnapshot).note : "");
      this.floatNoteTextarea.value = existingNote;
      this.floatNoteDisplay.style.display = "none";
      this.floatNoteEditor.style.display = "flex";
      this.clampFloatingBarToViewport();
      window.setTimeout(() => this.floatNoteTextarea.focus(), 10);
    } else {
      this.floatNoteEditor.style.display = "none";
      const note = this.activeMarkTarget?.note || "";
      this.renderNoteDisplay(note);
      this.clampFloatingBarToViewport();
    }
  }

  renderNoteDisplay(note) {
    if (note && note.trim()) {
      const sourcePath = this.activeMarkTarget?.file?.path || this.activeSourceFile?.path || "";
      renderNoteThread(this.app, this.floatNoteDisplayText, note, sourcePath);
      this.floatNoteDisplay.style.display = "block";
      this.floatNoteBtn.setText("改批注");
    } else {
      this.floatNoteDisplay.style.display = "none";
      this.floatNoteBtn.setText("批注");
    }
  }

  async saveInlineNote() {
    const newNote = this.floatNoteTextarea.value.trim();
    if (this.activeMarkTarget) {
      await this.updateExistingMark(this.activeMarkTarget.style, this.activeMarkTarget.color, newNote);
      this.toggleNoteEditor(false);
      new Notice(newNote ? "批注已保存" : "批注已清空");
      return;
    }
    await this.applyToActiveSelection(this.settings.lastStyle, this.settings.lastColor, newNote);
    if (newNote) new Notice("已添加手绘标注与批注");
  }

  async applyToActiveSelection(style, color, note) {
    const sel = this.activeSelectionSnapshot;
    if (!sel || !sel.trim()) {
      this.hideFloatingBar();
      return;
    }
    const finalNote = note !== null
      ? note
      : (hasHdhMarkup(sel) ? parseHdhAttrs(sel).note : "");

    this.settings.lastStyle = style;
    this.settings.lastColor = color;
    await this.saveSettings();

    const wrapped = wrapHdhMarkup(sel, style, color, finalNote);

    if (this.activeEditor) {
      const liveSel = this.activeEditor.getSelection();
      if (liveSel && liveSel === sel) {
        this.activeEditor.replaceSelection(wrapped);
      } else if (this.activeSelectionFrom && this.activeSelectionTo) {
        this.activeEditor.replaceRange(wrapped, this.activeSelectionFrom, this.activeSelectionTo);
      }
      this.activeEditor.blur();
    } else if (this.activeSourceFile) {
      // 阅读模式直接划选标注：在原文件中定位纯文本并包裹
      const targetText = sel.trim();
      await this.app.vault.process(this.activeSourceFile, (content) => {
        const idx = content.indexOf(targetText);
        if (idx === -1) return content;
        return content.slice(0, idx) + wrapHdhMarkup(targetText, style, color, finalNote) + content.slice(idx + targetText.length);
      });
      window.getSelection()?.removeAllRanges();
    }

    this.hideFloatingBar();
    this.scheduleRefreshOutline();
  }

  syncFloatingVisuals(activeStyle, activeColor) {
    if (!this.floatingEl) return;
    for (const [id, { btn, sample }] of this.floatStyleSamples.entries()) {
      sample.dataset.hdhColor = activeColor;
      btn.toggleClass("is-last", id === activeStyle);
    }
    for (const [id, dot] of this.floatColorDots.entries()) {
      dot.toggleClass("is-active", id === activeColor);
    }
  }

  clampFloatingBarToViewport() {
    if (!this.floatingEl || !this.floatingEl.hasClass("is-visible")) return;
    const barRect = this.floatingEl.getBoundingClientRect();
    const margin = 10;
    let left = parseFloat(this.floatingEl.style.left) || margin;
    let top = parseFloat(this.floatingEl.style.top) || margin;

    if (left + barRect.width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - barRect.width - margin);
    }
    if (top + barRect.height > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - barRect.height - margin);
    }
    this.floatingEl.style.left = `${Math.round(left)}px`;
    this.floatingEl.style.top = `${Math.round(top)}px`;
  }

  positionFloatingBar(rect) {
    this.floatingEl.addClass("is-visible");
    const barRect = this.floatingEl.getBoundingClientRect();
    const margin = 10;

    let left = rect.left + rect.width / 2 - barRect.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - barRect.width - margin));

    let top = rect.top - barRect.height - 10;
    if (top < margin) {
      top = rect.bottom + 10;
    }
    if (top + barRect.height > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - barRect.height - margin);
    }

    this.floatingEl.style.left = `${Math.round(left)}px`;
    this.floatingEl.style.top = `${Math.round(top)}px`;
  }

  openFloatingForExistingMark(view, markEl) {
    if (this.showTimer) {
      window.clearTimeout(this.showTimer);
      this.showTimer = null;
    }
    this.hideHoverTooltip();
    const style = markEl.dataset.hdh || "wave";
    const color = markEl.dataset.hdhColor || "purple";
    const note = markEl.dataset.hdhNote || "";
    const text = (markEl.textContent || "").trim();

    const scopeRoot = view.getMode() === "preview"
      ? view.contentEl.querySelector(".markdown-preview-view") || view.contentEl
      : view.contentEl.querySelector(".markdown-source-view") || view.contentEl;
    const allMarks = Array.from(scopeRoot.querySelectorAll("mark.hdh"));
    let occurrenceIndex = 0;
    for (const el of allMarks) {
      if (el === markEl) break;
      if (
        (el.dataset.hdh || "wave") === style &&
        (el.dataset.hdhColor || "purple") === color &&
        (el.textContent || "").trim() === text
      ) {
        occurrenceIndex++;
      }
    }

    this.activeEditor = null;
    this.activeSourceFile = view.file;
    this.activeSelectionSnapshot = "";
    this.activeSelectionFrom = null;
    this.activeSelectionTo = null;
    this.noteEditorOpen = false;
    this.activeMarkTarget = { view, file: view.file, style, color, note, text, occurrenceIndex };

    this.syncFloatingVisuals(style, color);
    this.floatClearBtn.style.display = "inline-flex";
    this.floatNoteEditor.style.display = "none";
    this.renderNoteDisplay(note);

    const rect = markEl.getBoundingClientRect();
    this.positionFloatingBar(rect);
  }

  async updateExistingMark(newStyle, newColor, newNote) {
    const target = this.activeMarkTarget;
    if (!target) return;

    const { view, file, style, color, text, occurrenceIndex } = target;
    const finalNote = newNote !== undefined ? newNote : target.note;

    this.settings.lastStyle = newStyle;
    this.settings.lastColor = newColor;
    await this.saveSettings();

    let updated = false;
    if (view.getMode() === "source" && view.editor) {
      const content = view.editor.getValue();
      const found = findMarkOccurrence(content, style, color, text, occurrenceIndex);
      if (found) {
        const replacement = wrapHdhMarkup(found.inner, newStyle, newColor, finalNote);
        view.editor.replaceRange(
          replacement,
          view.editor.offsetToPos(found.start),
          view.editor.offsetToPos(found.end)
        );
        view.editor.blur();
        updated = true;
      }
    } else if (file) {
      await this.app.vault.process(file, (content) => {
        const found = findMarkOccurrence(content, style, color, text, occurrenceIndex);
        if (!found) return content;
        updated = true;
        const replacement = wrapHdhMarkup(found.inner, newStyle, newColor, finalNote);
        return content.slice(0, found.start) + replacement + content.slice(found.end);
      });
    }

    if (updated) {
      target.style = newStyle;
      target.color = newColor;
      target.note = finalNote;
      this.syncFloatingVisuals(newStyle, newColor);
      if (!this.noteEditorOpen) {
        this.renderNoteDisplay(finalNote);
      }
      this.scheduleRefreshOutline();
    } else {
      this.hideFloatingBar();
    }
  }

  async removeExistingMark() {
    const target = this.activeMarkTarget;
    if (!target) return;

    const { view, file, style, color, text, occurrenceIndex } = target;
    if (view.getMode() === "source" && view.editor) {
      const content = view.editor.getValue();
      const found = findMarkOccurrence(content, style, color, text, occurrenceIndex);
      if (found) {
        view.editor.replaceRange(
          found.inner,
          view.editor.offsetToPos(found.start),
          view.editor.offsetToPos(found.end)
        );
        view.editor.blur();
      }
    } else if (file) {
      await this.app.vault.process(file, (content) => {
        const found = findMarkOccurrence(content, style, color, text, occurrenceIndex);
        if (!found) return content;
        return content.slice(0, found.start) + found.inner + content.slice(found.end);
      });
    }

    this.hideFloatingBar();
    this.scheduleRefreshOutline();
  }

  scheduleCheckSelection() {
    if (!this.settings.autoShowOnSelect) return;
    if (this.showTimer) window.clearTimeout(this.showTimer);
    this.showTimer = window.setTimeout(() => this.checkAndShowFloatingBar(), 120);
  }

  checkAndShowFloatingBar() {
    if (!this.settings.autoShowOnSelect || !this.floatingEl) return;
    // 如果当前正处于「点击已有标注」的编辑态，不要被 mouseup 定时器误关
    if (this.activeMarkTarget) return;

    const domSel = window.getSelection();
    const anchorNode = domSel && domSel.rangeCount > 0 ? domSel.anchorNode : null;
    const anchorEl = anchorNode && anchorNode.nodeType === 1 ? anchorNode : anchorNode?.parentElement;

    // 精准定位包含当前划选 DOM 节点的 MarkdownView，彻底避免侧边栏抢焦点导致找不到视图
    const view = this.findMarkdownViewForElement(anchorEl) || this.getBestMarkdownView();
    if (!view || !view.file) {
      this.hideFloatingBar();
      return;
    }

    const mode = view.getMode();
    let selText = "";
    let isSource = false;

    if (mode === "source" && view.editor) {
      const edSel = view.editor.getSelection();
      if (edSel && edSel.trim()) {
        const cursor = view.editor.getCursor("from");
        const lineText = view.editor.getLine(cursor.line) || "";
        if (!lineText.trim().startsWith("```")) {
          selText = edSel;
          isSource = true;
        }
      } else if (domSel && !domSel.isCollapsed && anchorEl && anchorEl.closest(".cm-content") && !anchorEl.closest(".HyperMD-codeblock")) {
        selText = domSel.toString();
        isSource = true;
      }
    } else if (mode === "preview") {
      if (domSel && domSel.rangeCount > 0 && !domSel.isCollapsed) {
        if (anchorEl && anchorEl.closest(".markdown-preview-view") && !anchorEl.closest("pre, code")) {
          selText = domSel.toString();
        }
      }
    }

    if (!selText || !selText.trim()) {
      this.hideFloatingBar();
      return;
    }

    let rect = null;
    if (domSel && domSel.rangeCount > 0 && !domSel.isCollapsed) {
      const r = domSel.getRangeAt(0).getBoundingClientRect();
      if (r && (r.width > 0 || r.height > 0)) rect = r;
    }
    if (!rect && this.lastMousePos) {
      rect = { left: this.lastMousePos.x, top: this.lastMousePos.y, width: 0, height: 18, bottom: this.lastMousePos.y + 18 };
    }
    if (!rect) return;

    this.hideHoverTooltip();
    this.activeMarkTarget = null;
    this.noteEditorOpen = false;
    this.activeEditor = isSource ? view.editor : null;
    this.activeSourceFile = view.file;
    this.activeSelectionSnapshot = selText;
    this.activeSelectionFrom = isSource && view.editor ? view.editor.getCursor("from") : null;
    this.activeSelectionTo = isSource && view.editor ? view.editor.getCursor("to") : null;

    this.syncFloatingVisuals(this.settings.lastStyle, this.settings.lastColor);
    this.floatClearBtn.style.display = hasHdhMarkup(selText) ? "inline-flex" : "none";
    this.floatNoteEditor.style.display = "none";
    this.renderNoteDisplay(hasHdhMarkup(selText) ? parseHdhAttrs(selText).note : "");

    this.positionFloatingBar(rect);
  }

  hideFloatingBar() {
    if (this.showTimer) {
      window.clearTimeout(this.showTimer);
      this.showTimer = null;
    }
    this.activeMarkTarget = null;
    this.activeEditor = null;
    this.activeSourceFile = null;
    this.activeSelectionSnapshot = "";
    this.activeSelectionFrom = null;
    this.activeSelectionTo = null;
    this.noteEditorOpen = false;
    if (this.floatingEl) {
      this.floatingEl.removeClass("is-visible");
      if (this.floatNoteEditor) this.floatNoteEditor.style.display = "none";
      if (this.floatNoteDisplay) this.floatNoteDisplay.style.display = "none";
    }
  }

  openPicker(editor) {
    const sel = editor.getSelection();
    if (!sel || !sel.trim()) {
      new Notice("请先选中需要标注的文字");
      return;
    }
    new HandDrawnModal(this.app, this, editor, sel).open();
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

module.exports = HandDrawnHighlightPlugin;
