# 手机端导航调整与「歌单」页设计方案（v2 · 色块撞击画幅版）

## 1. 背景与设计理念

1. **底栏去搜索、升二级**：将「搜索」从底部导航栏移除，改为二级页面（从「发现」页顶部搜索框推入当前导航栈）。
2. **底栏新增「歌单」入口**：底栏第二位替换为「歌单」，顶部沿用发现页的「搜索框 + 来源切换按钮」结构——右侧插件图标切换当前查看的插件来源，左侧输入框对当前插件的歌单列表做**实时本地过滤**。
3. **视觉重构原则（去卡片嵌套、去分割线、强色块撞击）**：
   - **绝不嵌套卡片、绝不滥用分割线或边框**，消除视觉杂乱。
   - **左留白、右出血（Right Full-Bleed）**：每行左侧保留页面标准 `20pt` 边距，右侧 `0pt` 边距直接出血贴合屏幕右边缘。
   - **封面通高 + 优势色横向渐变**：歌单封面高度 100% 撑满整行，从封面提取优势色衍生横向渐变一直拉到行尾，封面右缘自然融进渐变色带。
   - **封面右下角斜向梯形封面套**：基于封面优势色计算高对比点缀色，在封面右下角以斜向梯形封面套（Corner Sleeve）包住并标注两位序号（`01`, `02`, `03`…）。
   - **色块直接撞击（Zero-Gap Stack）**：行与行之间 `0pt` 间距直接贴合堆叠，靠相邻歌单各自封面优势色的色块碰撞本身完成视觉区分，形成极具冲击力与个性的黑胶侧脊 / 色票式歌单流。

---

## 2. 导航与路由变更（保持不变）

- 底栏四项：`发现 (home) · 歌单 (playlist) · 音乐库 (music) · 我的 (user)`。
- 「搜索」作为 `{ kind: "search" }` 推入发现页导航栈，`SearchPage` 顶栏左侧带返回箭头并自动聚焦。
- 共享状态层 `src/state/pluginPlaylists.ts` 与 Rust `me_playlists` 封面分辨率提升至 `512` 保持不变。

---

## 3. 封面取色与色带算法

### 3.1 复用并扩容现有取色管线

- 复用现有 Rust `core.coverSky(sourceId, cover)`（基于 `haiku_palette::extract_cover_sky_bytes`，返回 `{ light: { ink, glow }, dark: { ink, glow } }`，保留封面真实主导色相与彩度）。
- **`native/app/src/core.rs`**：将 `SKIES.truncate(32)` 扩容至 **`SKIES.truncate(128)`**，避免滚动歌单列表时频繁淘汰缓存。
- **JS 层内存缓存（`src/state/playlistColors.ts` 或 `src/ui/theme/palette.ts`）**：
  - 维护轻量 `Map<string, { light: { ink: string }; dark: { ink: string } } | null>` 缓存，列表行回收复用时同步命中，零闪烁。
  - 封面加载前或无封面歌单：基于 `item.id` 的确定性色相/明度回退，确保无封面歌单同样拥有克制且可区分的深灰/微染色块，不会出现白底断层。

### 3.2 OKLCH 色带与梯形封面套派生函数（`playlistBandPalette`）

在 `src/ui/theme/palette.ts` 中新增纯函数 `playlistBandPalette(ink: string | null, dark: boolean, index: number)`，输入封面主导色 `ink`（来自 `coverSky`）、当前深浅模式及行序号，输出整行配色：

| 角色 | 计算规则（OKLCH） | 视觉意图 |
|---|---|---|
| `bandStart` | 取 `ink` 的 `(h, c)`；彩色封面（`c >= 0.03`）取 `vivid = clamp(c * 1.15, 0.08, 0.16)`，浅色模式 `L = 0.40`，深色模式 `L = 0.32`；中性/黑白封面取 `c = 0.01`，`L = dark ? (index % 2 ? 0.27 : 0.23) : (index % 2 ? 0.36 : 0.31)` | 紧贴封面右缘的浓郁主色，饱和而沉稳，相邻行之间撞色鲜明 |
| `bandEnd` | 同色相 `h`，彩度衰减为 `vivid * 0.68`，明度再沉降 `0.10`（浅色 `L = 0.30`，深色 `L = 0.22`；中性封面同步降 `0.07`） | 向屏幕右缘延展的深邃渐变尾端，增加胶片暗部纵深感 |
| `ink` | `#ffffff` | 高对比纯白主文字（标题），在所有衍生深中调色带上稳定满足对比度 |
| `inkSecondary` | `#ffffffc7`（78% 白） | 创建者、底部元数据 |
| `inkMuted` | `#ffffff99`（60% 白） | 简介、弱提示 |
| `sleeveBg` | 同色相高明度/高彩度点缀色：彩色封面 `oklch(0.86, clamp(c * 1.35, 0.10, 0.18), h)`；中性封面 `#eceae6` | 封面右下角斜向梯形封面套底色——与深色封面和色带形成锐利撞色 |
| `sleeveInk` | `oklch(0.22, c * 0.45, h)`（中性封面 `#181818`） | 梯形封面套内的序号文字色，高对比、自带同色相和谐感 |
| `highlight` | 同 `sleeveBg` | 搜索筛选命中关键词的高亮色，比固定品牌色更融洽且在任意色带上都醒目 |
| `playBg` | `#ffffff29`（16% 白） | 右下角极简播放按钮底色 |

---

## 4. 视觉与布局规范

### 4.1 吸顶顶栏（保持复用 `SearchTopBar` + `SourcePicker`）

- 布局不变：吸顶 `safeArea().top + 56pt`，左侧实时筛选框（占位 `筛选歌单`）+ 右侧 `SourcePicker` 切换插件来源。
- 列表滚动时透明顶栏原生淡入玻璃背板。

### 4.2 极简卷首行（列表 header，无卡片、无边框）

- 顶栏下方 `4pt`，左右边距 `20pt`，下边距 `12pt`：
  - 一行基线对齐：左侧当前插件来源名（`18pt` `semibold` `foreground`）+ 右侧等宽总数/筛选计数（`11pt` `font-mono` `muted-foreground`，如 `18 张` 或 `4 / 18 张`）。
  - 仅当 `hasOwnershipSplit`（同时存在自建与收藏）时，下方 `8pt` 展示极简无底横排切换条：`全部 · 自建 · 收藏`（`13pt`，当前项 `foreground` `semibold` + 底部 `14×2.5pt` `primary` 短线，其余 `muted-foreground`）。

### 4.3 全出血撞色歌单行（`src/mobile/ui/PlaylistBandRow.tsx`，替代原 `PlaylistFilmCard.tsx`）

```
  20pt                                                  0pt (屏幕右边缘)
  │◄──►│◄── 108pt ──►│◄───────── 优势色横向渐变 ─────────►│
       ┌─────────────┬────────────────────────────────────┤
       │             │ 深夜公路与合成器                   │ ← 16pt bold 白字 (最多2行)
       │   歌单封面   │ Alex Chen                         │ ← 12pt 78%白 (创建者)
       │  (高度撑满)  │ 凌晨两点独自驾驶的合成器精选…       │ ← 11pt 60%白 (简介)
       │        ╱ 01 │ 42 首 · 12.4万播放 · 自建      (▶) │ ← 11pt mono 78%白 + 播放钮
       ├─────────────┴────────────────────────────────────┤ ← 0pt 间距，色块直接撞击
       │   下一张封面 │ 下一张歌单信息（完全不同的优势色带）  │
       │        ╱ 02 │ ...                                │
       └─────────────┴────────────────────────────────────┘
```

#### 精确几何与层级（零嵌套卡片、零分割线）

1. **外层定位与堆叠**：
   - 左侧 `marginLeft: 20pt`（`mobile-page-inset`），右侧 `marginRight: 0`（出血贴右边缘）。
   - 行高固定 **`108pt`**（`mobile-playlist-row-height`），行间距 **`0pt`**，上下直接贴合形成连续色块撞击。
   - **首尾微圆角**：列表第一行 `borderTopLeftRadius: 14pt`，最后一行 `borderBottomLeftRadius: 14pt`（仅 1 行时左上与左下均为 `14pt`），其余角与右侧边缘一律 **`0pt`**，保持凌厉的出血剪裁感。
   - 整行背景：`linear-gradient(to right, bandStart, bandEnd)`（`overflow: "hidden"`）。
   - 整行可点，推入 `SourceDetailPage`；按下反馈 `active:opacity-80`，无 hover。
2. **左侧通高封面（`108×108pt`）**：
   - `width: 108pt`, `height: 108pt`，`shrink-0`，`overflow: "hidden"`，`relative`；**无外框、无内衬、无圆角**，100% 撑满行高。
   - 底层：`ShelfCover`（`fallback="playlist"`，`objectFit: "cover"`）。
   - **右缘融色渐变遮罩**：绝对定位在封面最右侧 `28pt` 宽、`insetY: 0`，`linear-gradient(to right, transparent, bandStart)`，让封面画面无缝过渡到右侧优势色带，彻底消除硬切缝。
   - **右下角斜向梯形封面套（Diagonal Trapezoid Corner Sleeve）**：
     - 绝对定位在封面右下角（`right: 0`, `bottom: 0`, `width: 54pt`, `height: 24pt`, `overflow: "hidden"`, `pointerEvents: "none"`）。
     - 内部绘制一块 `backgroundColor: sleeveBg` 的纯色层，向左旋转形成干净的斜向切边（例如 `width: 66pt`, `height: 40pt`, `right: -8pt`, `bottom: -10pt`, `rotate: "-28deg"`，经外层 `54×24pt` `overflow-hidden` 裁切后呈现标准的**平顶斜边直角梯形封面套**）。
     - 梯形套右侧居中偏下放置两位等宽序号（`01`, `02`, `03`…）：`font-mono` `12pt` `bold`，颜色 `sleeveInk`，`right: 7pt`, `bottom: 4pt`。
3. **右侧信息区（`flex-1 min-w-0`, `pl-[14pt] pr-[16pt] py-[11pt]`, `justify-between`）**：
   - **上部信息**：
     - **歌单名称**：`16pt` `semibold`/`bold`，`lineHeight: 20pt`，颜色 `ink`（`#ffffff`），最多 2 行省略；筛选命中片段用 `highlight`（即封面自身派生亮色 `sleeveBg`）高亮。
     - **创建者（如有）**：`mt-[3pt]`，`12pt` `medium`，颜色 `inkSecondary`，单行省略（支持关键词高亮）。
     - **简介 / 副标题（如有）**：`mt-[3pt]`，`11pt`，颜色 `inkMuted`，单行省略（当标题仅 1 行且无创建者时可放宽至 2 行），支持关键词高亮。
   - **底部元数据与播放行（`flex-row items-center justify-between gap-2`）**：
     - 左侧元数据：`11pt` `font-mono` `inkSecondary`，单行省略，按可用项用 `·` 拼接：
       - `${trackCount} 首`
       - 播放量（如 `12.4万播放` / `3,280 播放`）
       - `owned === true ? "自建" : owned === false ? "收藏" : null`
       - `year`
       - `offline ? "离线" : null`
     - 右侧一键播放按钮：`28×28pt` 圆形，`backgroundColor: playBg`，`12pt` 白色 `play` 图标，`hitSlop` 补足 `44pt`，点击调用 `playHomeEntry` 直接起播，加载中 `opacity-40` 且禁用，失败弹 toast。

---

## 5. 骨架屏与空态同步调整

- **首次加载骨架**：5 行紧贴堆叠的右出血骨架条（左 `20pt`、右 `0pt`、高 `108pt`、`0pt` 间距，交替微差灰度 `bg-muted` 与略浅/略深一层以模拟色块节奏，左侧 `108×108pt` 方块占位 + 右侧 3 条文字占位，首尾左侧 `14pt` 圆角）。
- 其余空态（无来源、需登录、空歌单、筛选无匹配、错误重试）保持简洁无多余边框。

---

## 6. Token 与文件清理

- `src/ui/theme/haiku.json`：精简为本方案所需的 `mobile-playlist-*` 几何 token（`mobile-playlist-row-height: 6.75rem` / `108pt`、`mobile-playlist-bleed-width: 1.75rem` / `28pt`、`mobile-playlist-sleeve-width: 3.375rem` / `54pt`、`mobile-playlist-sleeve-height: 1.5rem` / `24pt`、`mobile-playlist-stack-radius: 0.875rem` / `14pt`、`mobile-playlist-title-size: 1rem`、`mobile-playlist-title-line: 1.25rem`、`mobile-playlist-play-size: 1.75rem`、`mobile-playlist-play-icon: 0.75rem`），**删除上一版未再使用的胶片卡片/装裱/边码冗余 token**。
- 删除 `src/mobile/ui/PlaylistFilmCard.tsx`，替换为 `src/mobile/ui/PlaylistBandRow.tsx`。
- 同步更新 `native/app/src/core.rs`（`SKIES` 缓存 32 → 128）、`src/ui/theme/palette.ts`（`playlistBandPalette`）、`src/mobile/pages/PlaylistsPage.tsx` 及 `docs/MOBILE.md`。

---

## 7. 验收标准

- [ ] 歌单列表无嵌套卡片、无分割线、无外描边；左侧留白 `20pt`、右侧 `0pt` 全出血，行高 `108pt`、行间 `0pt` 直接贴合撞色。
- [ ] 封面 `108×108pt` 通高撑满，右缘平滑融入由 `core.coverSky` 派生的优势色横向渐变，延伸至屏幕右边缘。
- [ ] 封面右下角呈现清晰的斜向梯形封面套，颜色随封面计算并清晰标注两位序号（`01`, `02`…）。
- [ ] 封面右侧完整呈现歌单名、创建者、简介、曲目数/播放量/自建或收藏/年份/离线等信息与一键播放按钮，浅色/深色/素色/多品牌下文字始终清晰可读，无 hover 效果。
- [ ] `nsh check` 与前端类型检查通过，并在 `nsh run MobilePreview.tsx --target macos --window-size 390x844` 中核验实际观感。
