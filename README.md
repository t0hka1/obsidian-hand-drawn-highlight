# Hand-Drawn Highlight (手绘高亮标注)

A lightweight, **zero-dependency** Obsidian plugin combining **Sylva-style hand-drawn annotations** with a **WeRead / Feishu-style commenting workflow**.

轻量、**零外部插件依赖**的 Obsidian 手绘文本标注插件：融合 **Sylva 手绘笔法** + **微信读书划选交互** + **飞书风格右侧批注栏**，适配桌面端与移动端。

---

## Features / 核心特性

- **8 Hand-Drawn Styles × 8 Colors（8 种手绘笔法 × 8 色）**：
  - 荧光笔 (`highlight`) · 下划线 (`underline`) · 波浪线 (`wave`) · 双下划线 (`double`)
  - 方框 (`box`) · 圆圈 (`circle`) · 删除线 (`strike`) · 划掉 (`cross`)
  - 8 种高颜值配色，自动适配明暗主题。
- **Floating Selection Bar & Click-to-Edit（划选即弹 & 单击原地修改）**：
  - 实时预览与阅读模式下划选文字自动弹出悬浮条，单击笔法 1 秒应用并自动收起源码；
  - 单击已有标注即可原地换色、换笔法、复制纯文本、复制 Markdown 引用块（含来源双链与批注）或清除。
- **Feishu-Style Comment Sidebar（飞书风格右侧批注栏）**：
  - 仅展示含批注的卡片（纯手绘划线不占侧栏空间），顶部引用条点击秒跳正文；
  - 支持多条追评（回复）、单击原地编辑，以及在「回复」框内直接 `Ctrl+V` 粘贴图片（自动转 WebP 存入 Obsidian 原生附件目录，单击图片支持大图预览）。
- **Hover Preview（悬停气泡预览）**：鼠标悬停在带批注角标的标注上即可预览文字与图片批注。
- **Zero Dependencies & Pure Inline Storage（零耦合无损存储）**：仅依赖 Obsidian 原生 API，数据以标准 `<mark class="hdh" ...>` 存在 Markdown 中，天然兼容 LiveSync / Git 多端同步。

---

## Installation / 安装方式

1. Download `main.js`, `manifest.json`, and `styles.css` from [Releases](https://github.com/t0hka1/obsidian-hand-drawn-highlight/releases) (or clone this repository).
2. Place them in `<YourVault>/.obsidian/plugins/hand-drawn-highlight/`.
3. Reload Obsidian and enable **Hand-Drawn Highlight** in `Settings → Community plugins`.
