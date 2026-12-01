"use strict";

const { Plugin, Modal, Notice, MarkdownView, PluginSettingTab, Setting } = require("obsidian");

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

const DEFAULT_DATA = {
  lastStyle: "wave",
  lastColor: "purple",
  autoShowOnSelect: true
};

function stripHdhMarkup(text) {
  return text.replace(/<mark\s+class="hdh"[^>]*>([\s\S]*?)<\/mark>/gi, "$1");
}

function wrapHdhMarkup(text, style, color) {
  const clean = stripHdhMarkup(text);
  return `<mark class="hdh" data-hdh="${style}" data-hdh-color="${color}">${clean}</mark>`;
}

function hasHdhMarkup(text) {
  return /<mark\s+class="hdh"[^>]*>/i.test(text);
}

class HandDrawnModal extends Modal {
  constructor(app, plugin, editor, selection) {
    super(app);
    this.plugin = plugin;
    this.editor = editor;
    this.rawSelection = selection;
    this.cleanText = stripHdhMarkup(selection).trim();

    const match = selection.match(/data-hdh="([^"]+)"[^>]*data-hdh-color="([^"]+)"/i);
    this.selectedStyle = match ? match[1] : plugin.settings.lastStyle;
    this.selectedColor = match ? match[2] : plugin.settings.lastColor;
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

    const footer = contentEl.createDiv({ cls: "hdh-footer" });
    const clearBtn = footer.createEl("button", {
      cls: "hdh-btn-clear",
      text: "清除标注",
      attr: { type: "button" }
    });
    clearBtn.addEventListener("click", () => {
      this.editor.replaceSelection(stripHdhMarkup(this.rawSelection));
      this.close();
    });

    const applyBtn = footer.createEl("button", {
      cls: "hdh-btn-apply",
      text: "应用标注 (Enter)",
      attr: { type: "button" }
    });
    applyBtn.addEventListener("click", () => this.applyAndClose());

    this.scope.register([], "Enter", (evt) => {
      evt.preventDefault();
      this.applyAndClose();
    });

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

    const wrapped = wrapHdhMarkup(this.rawSelection, this.selectedStyle, this.selectedColor);
    this.editor.replaceSelection(wrapped);
    this.editor.blur();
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
      .setDesc("在编辑/实时预览模式下划选文字后，自动在选区上方弹出 8 种笔法与 8 色快捷条（单机笔法即刻生效）。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoShowOnSelect)
          .onChange(async (val) => {
            this.plugin.settings.autoShowOnSelect = val;
            await this.plugin.saveSettings();
            if (!val) this.plugin.hideFloatingBar();
          })
      );
  }
}

class HandDrawnHighlightPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_DATA, await this.loadData());
    this.floatingEl = null;
    this.showTimer = null;
    this.activeEditor = null;

    this.addSettingTab(new HandDrawnSettingTab(this.app, this));
    this.createFloatingBar();

    // 命令 1：打开完整手绘标注面板
    this.addCommand({
      id: "open-hand-drawn-picker",
      name: "打开手绘标注面板",
      editorCallback: (editor) => {
        this.hideFloatingBar();
        this.openPicker(editor);
      }
    });

    // 命令 2：用上次笔法一键快速标注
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
      }
    });

    // 命令 3：清除选中文字的手绘标注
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
        this.hideFloatingBar();
      }
    });

    // 右键菜单保留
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

    // 监听选区变化：鼠标抬起或键盘划选后弹出悬浮笔法条
    this.registerDomEvent(document, "mouseup", (evt) => {
      if (this.floatingEl && this.floatingEl.contains(evt.target)) return;
      this.scheduleCheckSelection();
    });

    this.registerDomEvent(document, "keyup", (evt) => {
      if (evt.key === "Escape") {
        this.hideFloatingBar();
        return;
      }
      if (evt.shiftKey || evt.key.startsWith("Arrow")) {
        this.scheduleCheckSelection();
      }
    });

    this.registerDomEvent(document, "mousedown", (evt) => {
      if (this.floatingEl && this.floatingEl.contains(evt.target)) return;
      this.hideFloatingBar();
    });

    this.registerDomEvent(document, "scroll", () => {
      this.hideFloatingBar();
    }, true);
  }

  onunload() {
    if (this.showTimer) window.clearTimeout(this.showTimer);
    if (this.floatingEl) {
      this.floatingEl.remove();
      this.floatingEl = null;
    }
  }

  createFloatingBar() {
    const bar = document.body.createDiv({ cls: "hdh-float-bar" });
    // 阻止 mousedown 抢焦点，确保编辑器选区不丢失
    bar.addEventListener("mousedown", (e) => e.preventDefault());

    // 第一行：8 种手绘笔法（单击即刻应用！）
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
        if (!this.activeEditor) return;
        const sel = this.activeEditor.getSelection();
        if (!sel || !sel.trim()) {
          this.hideFloatingBar();
          return;
        }
        this.settings.lastStyle = s.id;
        await this.saveSettings();
        this.activeEditor.replaceSelection(wrapHdhMarkup(sel, s.id, this.settings.lastColor));
        this.activeEditor.blur();
        this.hideFloatingBar();
      });
      this.floatStyleSamples.set(s.id, { btn, sample });
    }

    // 第二行：8 色圆点 + 清除按钮 + 完整预览按钮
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
        this.settings.lastColor = c.id;
        await this.saveSettings();
        this.syncFloatingVisuals();
      });
      this.floatColorDots.set(c.id, dot);
    }

    const actions = bottomRow.createDiv({ cls: "hdh-float-actions" });

    this.floatClearBtn = actions.createEl("button", {
      cls: "hdh-float-action-btn is-danger",
      text: "清除",
      attr: { type: "button", title: "清除选中文字的手绘标注" }
    });
    this.floatClearBtn.addEventListener("click", () => {
      if (!this.activeEditor) return;
      const sel = this.activeEditor.getSelection();
      if (sel) {
        this.activeEditor.replaceSelection(stripHdhMarkup(sel));
      }
      this.hideFloatingBar();
    });

    const moreBtn = actions.createEl("button", {
      cls: "hdh-float-action-btn",
      text: "预览",
      attr: { type: "button", title: "打开大预览面板" }
    });
    moreBtn.addEventListener("click", () => {
      const editor = this.activeEditor;
      this.hideFloatingBar();
      if (editor) this.openPicker(editor);
    });

    this.floatingEl = bar;
    this.syncFloatingVisuals();
  }

  syncFloatingVisuals() {
    if (!this.floatingEl) return;
    const color = this.settings.lastColor;
    const style = this.settings.lastStyle;
    for (const [id, { btn, sample }] of this.floatStyleSamples.entries()) {
      sample.dataset.hdhColor = color;
      btn.toggleClass("is-last", id === style);
    }
    for (const [id, dot] of this.floatColorDots.entries()) {
      dot.toggleClass("is-active", id === color);
    }
  }

  scheduleCheckSelection() {
    if (!this.settings.autoShowOnSelect) return;
    if (this.showTimer) window.clearTimeout(this.showTimer);
    this.showTimer = window.setTimeout(() => this.checkAndShowFloatingBar(), 120);
  }

  checkAndShowFloatingBar() {
    if (!this.settings.autoShowOnSelect || !this.floatingEl) return;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || view.getMode() !== "source") {
      this.hideFloatingBar();
      return;
    }

    const editor = view.editor;
    const selText = editor.getSelection();
    if (!selText || !selText.trim()) {
      this.hideFloatingBar();
      return;
    }

    // 确认 DOM 选区位于当前编辑器正文内，避免选中弹窗/侧边栏时误触发
    const domSel = window.getSelection();
    if (!domSel || domSel.rangeCount === 0 || domSel.isCollapsed) {
      this.hideFloatingBar();
      return;
    }
    const anchorNode = domSel.anchorNode;
    const anchorEl = anchorNode && anchorNode.nodeType === 1 ? anchorNode : anchorNode?.parentElement;
    if (!anchorEl || !anchorEl.closest(".cm-content")) {
      this.hideFloatingBar();
      return;
    }

    // 代码块内不弹出
    if (anchorEl.closest(".HyperMD-codeblock")) {
      this.hideFloatingBar();
      return;
    }

    const range = domSel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      this.hideFloatingBar();
      return;
    }

    this.activeEditor = editor;
    this.syncFloatingVisuals();
    this.floatClearBtn.style.display = hasHdhMarkup(selText) ? "inline-flex" : "none";

    // 先显示以测量真实宽高，再精准定位到选区上方（贴顶则自动翻转到下方）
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
      top = window.innerHeight - barRect.height - margin;
    }

    this.floatingEl.style.left = `${Math.round(left)}px`;
    this.floatingEl.style.top = `${Math.round(top)}px`;
  }

  hideFloatingBar() {
    if (this.floatingEl) {
      this.floatingEl.removeClass("is-visible");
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
