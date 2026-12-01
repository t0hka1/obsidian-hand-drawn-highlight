# Hand-Drawn Highlight (手绘高亮标注)

A lightweight, zero-dependency Obsidian plugin for annotating text with **8 hand-drawn styles × 8 colors**, featuring a **floating selection bar** and a **live preview picker**.

轻量、零依赖的 Obsidian 手绘文本标注插件：支持 **8 种手绘笔法 × 8 种配色**，划选文字自动弹出悬浮笔法条，单击即刻生效，适配桌面端与移动端。

---

## Features / 核心特性

- **8 Hand-Drawn Styles（8 种手绘笔法）**：
  - 荧光笔 (`highlight`) · 下划线 (`underline`) · 波浪线 (`wave`) · 双下划线 (`double`)
  - 方框 (`box`) · 圆圈 (`circle`) · 删除线 (`strike`) · 划掉 (`cross`)
- **8 Colors（8 种配色）**：樱花粉、暖阳黄、薄荷绿、天空蓝、薰衣草紫、活力橙、珊瑚红、湖水青，自动适配明暗主题。
- **Floating Selection Bar（划选即弹悬浮条）**：在编辑/实时预览模式下选中正文自动弹出，单击笔法 1 秒应用并自动收起源码；代码块内自动屏蔽防打扰（可在设置页开关）。
- **Live Preview Picker（大预览面板）**：右键菜单 `✏️ 手绘标注...` 或命令面板呼出，支持实时预览、双击应用、`Enter` 快捷应用与一键清除。
- **Pure Inline Storage（纯内联无损存储）**：以标准 `<mark class="hdh" data-hdh="..." data-hdh-color="...">文本</mark>` 存储在 Markdown 中，天然兼容 LiveSync / Git 等多端同步，停用插件也不丢正文。

---

## Installation / 安装方式

### Manual / 手动安装
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest [Releases](https://github.com/t0hka1/obsidian-hand-drawn-highlight/releases).
2. Place them in `<YourVault>/.obsidian/plugins/hand-drawn-highlight/`.
3. Reload Obsidian and enable **Hand-Drawn Highlight** in `Settings → Community plugins`.

### BRAT
Add `t0hka1/obsidian-hand-drawn-highlight` in the BRAT plugin.

---

## Usage / 使用说明

1. **Floating Bar**：Select any text in Live Preview / Source mode → pick color (optional) → click any style to apply immediately.
2. **Context Menu / Hotkey**：Right-click selected text → `✏️ 手绘标注...`, or bind a hotkey to `Hand-Drawn Highlight: 打开手绘标注面板`.
3. **Clear**：Select annotated text → click `清除` in the floating bar or run `清除选中文字的手绘标注`.
