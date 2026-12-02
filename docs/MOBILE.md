# 手机版架构

手机版和桌面版是**同一个应用**：同一个 `nsh.json`、同一个 `native/app` crate、同一套领域 crate、同一个 `App.tsx` 入口。区别只在“壳”和“屏幕”。

```
App.tsx ── platform.desktop ? AppShell : MobileShell
              │                      │
        src/shell/  src/pages/   src/mobile/        ← 各自的壳与屏幕，互不 import
              └──────────┬───────────┘
                    共享层（不认识平台）
        src/state/  src/ui/theme/  src/ui/Icon.tsx  纯函数工具
                         │ import { Core } from "haiku/native"
        native/app（同一份导出面；桌面专属能力在手机上是空实现）
                         │
        领域 crate（haiku-playback / plugins / store / audio …，零改动或仅 cfg）
```

## 1. 目录与依赖方向

| 目录 | 放什么 | 可以 import |
|---|---|---|
| `src/mobile/` | `MobileShell.tsx`、`tabs.ts`（Tab 定义与每个 Tab 的导航栈）、`pages/`（手机屏幕）、`ui/`（手机组件） | 共享层、`nsh`、`nsh/base`、`nsh/mobile` |
| `src/shell/` `src/pages/` | 桌面壳与桌面屏幕（现状不动） | 共享层、`nsh/desktop` |
| `src/state/` | 业务状态镜像与数据加载逻辑，**不含 JSX，不 import `nsh/desktop` / `nsh/mobile`** | `nsh`、`haiku/native` |
| `src/ui/theme/` `src/ui/Icon.tsx` | 主题与图标，两端共用 | `nsh` |

规则：

- `src/mobile` 与 `src/shell`、`src/pages` 互不 import。手机需要的逻辑如果还埋在桌面页面里，先把它抽到 `src/state/`（无 JSX），桌面改为调用它，行为不变；**不复制粘贴**。
- 共享的是状态和数据，不是屏幕。桌面组件为指针与高密度设计，手机屏幕重新写，用同一套 token。
- 业务状态依旧全部归 Rust（见 `ARCHITECTURE.md` §3）。手机不另起一套状态。

## 2. 入口

```tsx
// App.tsx
mount(platform.desktop ? AppShell : MobileShell);
```

`platform.desktop` 为 false 的情况：iOS、Android、Mac Catalyst、手机/平板形态的浏览器。

## 3. 手机壳（MobileShell）

- **导航**：自绘悬浮玻璃导航栏 `GlassTabBar`（见 §3.1）+ 每个 Tab 一个 `NavStack`（`createNavStack` 放在模块顶层，热更新与切 Tab 不丢页面）。切 Tab 只切换显示，各 Tab 的页面栈保留。不用系统 `TabBar`：Android 的 Material 导航栏做不出这个样式，两端统一自绘。
- **Tab**：发现 · 歌单 · 音乐库 · 我的。
- **页面**：每个 `NavPage` 同时给 `title`（系统标题栏）；Android 返回键由 NavStack 处理，需要拦截时用 `BackHandler`。
- **迷你播放条**：悬浮在 TabBar 上方，见 §3.5。滚动内容底部预留其高度。
- **沉浸式状态栏**：内容画到状态栏下面（edge-to-edge），状态栏背景透明，图标颜色跟随主题（浅色主题深色图标、深色主题浅色图标；详情页头部渐变较深时也按主题，不单独切换）。用 `nsh/base` 的状态栏能力设置。`MobileShell` 不再给整页加顶部安全区留白，由每个页面自己的顶栏处理。
- **安全区**：顶部、底部用 `env(safe-area-inset-*)`，不写死数值。

### 3.1 悬浮玻璃导航栏（GlassTabBar）

外形：iOS 26 风格的胶囊，悬浮在内容之上，不占布局。

| 项 | 值（token） |
|---|---|
| 位置 | 左右距屏幕边 `mobile-tabbar-inset` 20pt；底部距安全区上沿 `mobile-tabbar-gap` 8pt |
| 尺寸 | 高 `mobile-tabbar-height` 50pt，圆角为高度一半（`rounded-full`） |
| 条目 | 等分宽度；图标 18pt 在上，标签 10pt medium 在下，间距 2pt；未选中 `foreground` 70%，选中 `primary` |
| 选中指示 | 胶囊内一块**带主题色**的小胶囊（`mobile-tabbar-pill`，四周内缩 4pt，全圆角），覆盖的图文使用品牌色。颜色在 `palette.ts` 由 `primary` 推导：浅色 = `primary` 14% 叠在白 85% 上，深色 = `primary` 24% 叠在白 10% 上；素色主题同规则（取素色的 `primary`）。着色器里的顶部高光与亮边保持，但高光强度降到原来一半，避免把颜色冲白。底栏底板本身不变 |
| 内容避让 | 页面滚动内容底部留 `mobile-tabbar-clearance` = 高度 + 间距 + 16pt，另加底部安全区；迷你播放条可见时再加它的高度与间距（§3.5） |

材质（从下到上三层）：

1. **底板**：`glassEffect: "regular"`（iOS 26 原生液态玻璃）+ `backdropFilter: blur(24px)` + 半透明 `mobile-tabbar-surface` 洗色（其他系统的回退），细高光描边 + 轻投影。没有可用模糊的系统退回实色底，保证可读。
2. **条目层**：图标和标签。整层包在 `ShaderEffect` 里。
3. **透镜**：着色器在指示器位置画一个"水滴"，读取条目层的画面（`sample_content`），然后：
   - 透镜内部放大约 1.15 倍；
   - 边缘按到边缘的距离做折射偏移；透镜覆盖到的图标和文字实时变为全不透明的 `primary`，边缘平滑过渡到 70% 的 `foreground`；
   - 顶部有一道弧形高光，边缘有一圈亮边。

交互（全部用动画值驱动，跑在 UI 线程上，JS 只在开始和结束时介入）：

- **静止**：透镜退化为普通选中指示（`press` = 0，不做折射）。
- **按下**：`press` 弹簧到 1，透镜放大（横 1.2、纵 1.35，可以超出胶囊，用 `maxSampleOffset` 留余量），露出折射效果。
- **拖拽**：`pan.x` 让透镜跟手，限制在胶囊内；透镜下的图标被实时放大折射。拖动速度让透镜沿运动方向略微拉长，停下时回弹。
- **松手 / 点按**：确定目标 Tab 时立即切换页面，同时透镜从当前位置弹向目标，`press` 回到 0。取消拖拽时透镜回到当前 Tab。
- 系统开启"减少动态效果"时：没有折射和形变，只做滑动。
- 无障碍：每个条目是 `role="tab"`，有标签，有选中状态。

### 3.2 发现页顶栏（搜索与来源切换）

顶栏吸顶，不随列表滚走，盖在列表上方（绝对定位）；列表头部留出同样高度的空位。

- **布局**：顶栏总高 = 顶部安全区 + 56pt；搜索行高 36pt，上留 8pt、下留 12pt（下方略多，与状态栏到搜索框的视觉距离平衡），左右边距 20pt。
- **搜索框**（`flex-1`）：高 36pt，全圆角，底色 `mobile-search-surface`，**无投影**，靠底色与背景区分（底色规则见 §3.11「表面层级」）。内边距左右 12pt，16pt 搜索图标 · 6pt · 14pt 占位文字（`muted-foreground`）。点按在发现页的导航栈推入搜索页（§3.8）。
- **来源按钮**：搜索框右侧 10pt，30pt 圆形（比搜索框矮，与其垂直居中对齐；`hitSlop` 补到 44pt），底色同搜索框，无投影。当前来源 logo 裁成圆形、`objectFit: cover`、内缩 2pt；没有 logo 时 18pt antenna 图标。只有一个来源时也显示但不可点。点按弹出来源菜单（同 MB-02a）。
- **顶栏背景**：列表在顶部时完全透明（页面背景透出，状态栏与搜索行融为一体）；列表向上滚动 0→24pt 时，整宽玻璃背板（`glassMaterial`，含状态栏区域）透明度 0→1，底部一条 hairline `border` 同步淡入。透明度由原生滚动值 `interpolate`，不经 JS。

### 3.3 发现页书架

搜索入口和来源导航（§3.2）之下，按来源返回的顺序逐个排书架。字号和间距统一取 §3.4 的刻度。

| 书架 | 判定 | 样式 |
|---|---|---|
| 精选大卡 | `kind === "entries"` 中可播放的条目（playlist / radio / album / toplist / program） | 横滑大卡，见下 |
| 快捷入口 | `kind === "entries"` 中其余条目（如分类） | 大卡下方一行横滑胶囊：高 30pt，`bg-muted`，13pt 文字，左右内边距 12pt，间距 8pt |
| 歌曲 | `kind === "tracks"`，非 feed | 横向分页的三行歌曲列，见下 |
| 卡片 | 其余 kind（歌单、专辑、歌手、榜单……） | 横滑方形卡：封面 112pt、圆角 `radius-panel`，封面下 8pt 是标题 12pt 两行（行高 16pt）；歌手封面为圆形；榜单不显示标题 |
| 瀑布流 | `layout === "feed"` | 双列网格，封面下 8pt 是标题 13pt 单行，歌手 11pt；行间距 20pt |

**书架标题**：书架之间留 32pt，标题行高 28pt，标题与内容之间 12pt。标题 18pt semibold `foreground` 单行省略。有 `more` 时右侧是“更多”+ 右箭头（12pt `muted-foreground`，箭头 14pt）。页面第一个书架若是精选大卡，不显示标题，大卡在顶栏下方 12pt。实测顶栏下内边距 12pt 加这 12pt，搜索框底到大卡顶约 24pt；它比“大卡底到下一书架标题”（32pt + 标题行内留白，约 36pt）略紧，比例约 2:3：搜索框是轻量元素，与紧随其后的内容应比书架之间更亲密，又不至于贴住。

**精选大卡**：

- 宽 144pt，高 184pt（高宽比 ≈ √φ），圆角 14pt，卡间距 12pt；左侧对齐页面边距，一屏露出约 2.3 张，提示可横滑。
- 封面铺满。上下各叠一层由深到透明的渐变（上 45%、下 55% 高度），保证白字可读。
- 左上：标题 15pt semibold `cover-foreground`，最多两行（行高 20pt），内边距 12pt。
- 左下：类型标签 11pt `cover-foreground` 80%，内边距 12pt。
- 右下：32pt 白色圆形播放按钮（图标 16pt，`mobile-hero-play-icon` 色），距卡边 10pt，`hitSlop` 补到 44pt。
- 点卡片：电台直接开播，其余进入详情。点播放按钮：电台开播；集合取全部曲目后顺序播放。请求中按钮半透明并禁用。

**歌曲书架**：

- 每列三行，列宽 = 屏幕宽 − 页面左边距 − 32pt，下一列露出约 12pt 以上；按列吸附分页，列间距 12pt。
- 行高 64pt，行间无分隔线：48pt 方形封面（圆角 6pt）· 12pt · 文字列 · 右侧 44pt 播放图标区（18pt 图标，`muted-foreground`）。
- 文字列（行间 2pt）：标题 14pt medium `foreground` 单行；歌手 12pt `muted-foreground` 单行。有音质时，音质小标签（10pt，`bg-muted` 胶囊，内边距 5pt×1pt）放在歌手前面同一行，间距 6pt，不再单占一行。
- 正在播放的那首标题用 `primary`。点整行：从这首开始，以整个书架为队列播放。

**加载与错误**：首次加载时画骨架（两张 `bg-muted` 大卡 + 三行歌曲占位，尺寸同实物），不显示“正在加载”文字。播放等操作失败时，在出错的书架下方显示一行 `destructive` 文字。

**虚拟化**：外层是一个纵向 `List`。非 feed 书架各占一行，feed 书架按两项一行拆开；横滑书架内部也是虚拟化的横向 `List`。页面顶部那些较重的横滑书架放在 `List` 的 header 里只建一次，feed 行参与回收（与桌面首页同样的做法）。

### 3.4 字号与留白刻度

页面只用下面这些值，不另造。间距 12 · 20 · 32 相邻比约 φ，书架标题 18 与说明文字 11 之比约 φ；层级靠字重和颜色拉开，不靠放大字号。

| 用途 | 值 |
|---|---|
| 页面左右边距 | 20pt |
| 书架之间 / 书架标题到内容 / 卡片间距 | 32 / 12 / 12pt |
| 书架标题 | 18pt semibold |
| 搜索占位、大卡标题 | 15pt（大卡 semibold） |
| 歌名 | 14pt medium |
| 瀑布流标题、快捷入口 | 13pt |
| 歌手、卡片标题、“更多” | 12pt |
| 大卡类型、瀑布流歌手 | 11pt |
| 音质标签 | 10pt |

### 3.5 迷你播放条

- **位置与外形**：悬浮在玻璃底栏正上方 8pt，左右边距与底栏相同（`mobile-tabbar-inset`），高 48pt，全圆角，材质与底栏底板相同（复用 `glassSurface` / `glassMaterial`，不需要透镜着色器）。没有当前曲目时整条不渲染，内容避让也不加它的高度。
- **内容**（左右内边距 8pt / 12pt）：
  - 左：34pt 圆形封面（`objectFit: cover`）。
  - 12pt 后是文字列（`flex-1`）：歌名 14pt medium `foreground` 单行省略，下面歌手 12pt `muted-foreground` 单行省略。
  - 右：三个 36pt 圆形按钮，间距 2pt，图标 18pt `foreground`：
    1. 播放 / 暂停，外圈是 2pt 的环形进度：轨道 `border`，进度 `primary`，从 12 点钟方向顺时针。
    2. 下一首。
    3. 播放队列：弹出底部 sheet，标题“播放队列 · N 首”，虚拟化列表，行样式同 §3.3 歌曲行，当前曲目标题 `primary`，点行跳到该曲。
  - 每个按钮 `hitSlop` 补到 44pt。
- **进度环必须是 Rust 组件**，像桌面 `player_dock` 里的 `seek_bar` 一样直接绑定播放时钟，JS 不接收逐帧位置。
- 点封面和文字区：打开正在播放页（§3.7）。
- 加载中（缓冲）时播放按钮图标换成小转圈；播放出错用一次 toast，不在条上显示文字。

### 3.6 歌单详情页

适用于 playlist / album / toplist / program；artist 同一页，多一个专辑横滑书架。发现页点卡片、大卡、瀑布流项和“更多”（指向上述类型时）都推入这一页。分类等其他引用仍进占位页。

**顶部**：

- 不用系统标题栏（`headerVisible={false}`）。顶栏高 = 顶部安全区 + 48pt，内容画到状态栏下面。
- **静止（未滚动）**：顶栏背景透明，左侧是 36pt 圆形玻璃返回按钮（`glassSurface`，20pt 左箭头 `foreground`），距左边 16pt，在 48pt 内垂直居中。
- **滚过封面后**（滚动 0→48pt 区间插值，原生驱动）：
  - 顶栏背景淡入，用**不透明度更高**的表面：`mobile-detail-bar-surface`（浅色约 `background` 92%、深色约 90%）+ 模糊，底部 hairline `border`；保证底下的封面和文字不会透出来干扰标题。
  - 返回按钮不再是“玻璃叠玻璃”：圆形底从玻璃交叉淡变为实色 `mobile-detail-back-surface`（浅色约 `foreground` 8%，深色约白 14%，不透明、无模糊），直径 36→32pt，箭头始终 `foreground` 100%、20pt，保证收起后轮廓清楚。
  - 标题 15pt semibold 淡入，居中，左右各留 56pt 避开返回按钮，单行省略。
- 返回按钮命中区始终 44pt。

**头部**（列表 header，内边距左右 20pt）：

- 背景：整个头部区域叠一层由 `playlistAccent(cover)` 取色的竖向渐变，顶部 ~35% 不透明度，到头部底部完全透明融入 `background`。
- 封面 136pt 方形，圆角 14pt，轻投影（同搜索框）；在顶栏下方 8pt。头部渐变从屏幕最顶端（状态栏下面）开始铺。封面右侧 16pt 是信息列：
  - 标题 18pt semibold，最多 3 行。
  - 8pt 下：创建者（20pt 圆形头像 · 6pt · 12pt `muted-foreground`），没有就省略。
  - 再下 4pt：“N 首” · 播放量等元数据，12pt `muted-foreground`。
- 简介：封面下 16pt，12pt `muted-foreground`，两行省略，行高 18pt；点按展开全部、再点收起。
- 操作行：简介下 20pt。“播放全部”胶囊高 44pt、`flex-1`、`bg-primary`，16pt 播放图标 · 6pt · 14pt medium `primary-foreground`；右侧 12pt 一个 44pt 圆形收藏按钮（`bg-muted`，心形图标，已收藏用实心 `primary`）。不支持收藏的来源不显示该按钮。
- 歌曲表头：操作行下 24pt，“歌曲” 18pt semibold + 6pt + 数量 12pt `muted-foreground`，与 §3.3 书架标题同一规格；下面 4pt 开始列表。
- artist：歌曲表头前插一个“专辑”横滑卡片书架（复用发现页卡片书架）。

**歌曲列表**：

- 外层就是一个虚拟化 `List`，header 为上面的头部，行为 §3.3 歌曲行组件（64pt、48pt 封面、14/12pt、音质标签与歌手同排），右侧 44pt 区域放“更多”图标而不是播放图标（这次点了不响应，MB-04 接操作菜单）。正在播放的那首标题 `primary`。
- 点行：以全部已加载曲目为队列，从这首开始播放。“播放全部”与桌面一致：先取完所有分页再从头顺序播放，并记录歌单历史。
- 滚到底自动加载下一页；底部留 `mobile-tabbar-clearance`（含迷你播放条）。下拉刷新重载第一页。

**加载与错误**：首次加载画骨架（136pt 封面块 + 两行标题条 + 6 行歌曲占位）；失败显示一行 `destructive` 文字和“重试”按钮。加载更多失败在列表底部显示同样的一行。

### 3.7 正在播放页

从迷你播放条向上展开的全屏页，盖住底栏和迷你条。两个 Tab：**封面**、**歌词**，左右滑动或点顶部标签切换。

**外观**：沉浸、深色，与桌面正在播放同一套取色（`player_theme`：由封面派生的深色背景，文字白色）。背景 = 封面取色的纵向渐变（上浅下深）+ 一层大半径模糊的封面（不支持模糊时只用渐变）。打开期间状态栏图标为浅色，关闭后恢复主题色。所有文字用白色加不透明度区分层级：主 100%、次 65%、弱 40%。

**顶栏**（安全区下 44pt）：

- 左：44pt 区域里 24pt 下箭头，关闭页面。
- 中：两个标签“封面”“歌词”，间距 24pt；当前 15pt semibold 100%，其他 15pt regular 50%；当前标签下方 4pt 有一个 14×3pt 的白色圆角短条，切换时随滑动进度平移（原生动画值驱动）。
- 右：44pt 占位保持标签居中（这次不放按钮）。

**封面 Tab**（顶栏到控制区之间垂直居中）：

- 封面边长 = 屏幕宽 − 2 × 32pt，圆角 20pt，大投影（y 16pt、模糊 40pt、黑 35%）。暂停时缩到 0.92，播放时回到 1，弹簧动画；减少动态效果时直接切换。
- 封面下 32pt 是信息行：左侧标题 22pt semibold 单行省略，下方 6pt 歌手 15pt 65% 单行；右侧 44pt 心形收藏按钮（已收藏实心 `primary`）。左右边距与封面对齐。
- 信息行下 16pt：当前一句歌词预览，15pt 65%，单行省略，没有歌词时不占位。点它切到歌词 Tab。

**歌词 Tab**：

- 顶部一行小信息：40pt 圆角 8pt 封面 · 12pt · 标题 15pt semibold / 歌手 12pt 65%，左右边距 32pt。
- 下面是全部歌词，左对齐，左右边距 32pt：当前行 22pt semibold 100%，其他行 17pt 40%，行间距 20pt；当前行停在歌词区高度的 1/3 处，平滑滚动跟随。手动滚动后暂停跟随，停止滚动 3 秒后恢复。点某一行跳到该行时间。上下边缘 48pt 淡出遮罩。
- 无歌词：居中“暂无歌词” 15pt 40%；加载中：沿用桌面的占位行。
- 歌词、当前行、逐字进度都在 Rust 里绑定时钟，复用桌面 `lyrics_view` 的逻辑（让它在手机上也能编译，只把桌面专属的部分 cfg 掉），不把歌词行或位置传给 JS。

**控制区**（两个 Tab 共用，固定在底部，底部留安全区 + 24pt，左右边距 32pt）：

- 进度条：复用 Rust `SeekBar`（`now_playing` 配色），拖动跳转；时间 11pt 65%，放在进度条下方两端。
- 进度条下 20pt 是控制行，五个按钮等分宽度：播放模式（顺序 / 单曲循环 / 随机，24pt，点按循环切换）· 上一首（32pt）· 播放/暂停（64pt 白色圆底，深色 28pt 图标）· 下一首（32pt）· 播放队列（24pt，打开 §3.5 的队列 sheet）。图标白色，模式为非顺序时用 100%，否则 65%。
- 缓冲时播放按钮图标换成转圈。

**进出场**：从底部滑入 320ms、滑出 240ms，与桌面同一缓动；减少动态效果时改为淡入淡出。下拉（整页向下拖动超过 120pt 或速度够快）、下箭头、Android 返回键都关闭。没有当前曲目时自动关闭。

### 3.8 搜索页

搜索是发现页的二级页面。首次推入时自动聚焦输入框并弹出键盘。左侧 22pt 返回箭头的命中区为 44pt，点箭头、系统返回手势或 Android 返回键均可出栈。从结果详情返回时保留关键词、结果与滚动位置，键盘保持收起。搜索页与详情页都为底栏和迷你播放条预留空间。

**顶栏**（与发现页顶栏同一套：吸顶、安全区 + 56pt、玻璃背板随滚动 0→24pt 淡入、hairline）：

- 输入框：外形与发现页搜索框完全一致（36pt、`mobile-search-surface`、16pt 图标 · 6pt · 14pt 文字）。占位“搜索歌曲、歌手、歌单”。有文字时右端 16pt 圆形清除按钮（`muted-foreground`，命中区 44pt），点按清空并保持聚焦。键盘回车键为“搜索”。
- 右侧：与发现页相同的 30pt 圆形来源按钮和来源菜单（只列出支持搜索的来源；选择存 `searchSourceId`）。两页复用同一组件。
- 有结果时顶栏下多一行类型标签（属于顶栏，一起吸顶，整个顶栏高 +40pt）：当前来源支持的类型（曲目 / 专辑 / 歌手 / 歌单 / 节目），左边距 20pt、间距 24pt，可横滑；当前 14pt semibold `foreground`，其他 14pt regular `muted-foreground`；当前项下方 14×3pt `primary` 圆角短条，切换时短条滑动到新位置（200ms）。切换类型立即用同一关键词重新搜索。

**空关键词（历史）**：

- 标题行：顶栏下 12pt，“搜索历史” 15pt semibold + 右侧 32pt 垃圾桶图标（18pt `muted-foreground`），点按弹确认“清空搜索历史？”（取消 / 清空，清空为 destructive）。没有历史时整块不显示，改为居中弱提示“输入关键词，搜索歌曲、歌手、歌单” 13pt `muted-foreground`，距顶栏 64pt。
- 历史胶囊：标题下 12pt，自动换行，高 30pt、`bg-muted`、全圆角、13pt `foreground`、左右内边距 12pt、间距 8pt；单个最长 160pt 省略。最多显示 3 行，超出时末尾一个“展开”胶囊（下箭头图标），展开后显示全部。点按以该词搜索；长按弹出“删除这条记录”菜单。

**结果**：

- 曲目：复用 `TrackRow`（64pt、48pt 封面），标题与歌手中命中的片段（`highlightRuns`）用 `primary`；右侧放播放图标。点行：插入到当前曲目之后并立即播放（与桌面 `insertOnPlay` 一致）。
- 专辑 / 歌单 / 节目：64pt 行，48pt 方形封面圆角 6pt · 12pt · 标题 14pt medium（命中片段 `primary`）/ 副标题 12pt `muted-foreground`（规则同桌面 `entitySubtitle`）；右侧 16pt 右箭头 `muted-foreground`。点按推入歌单详情页（§3.6）。
- 歌手：同上，但头像为 48pt 圆形，副标题为歌曲数/粉丝等元数据。
- 无封面时用桌面同样的占位图标（`entityFallbackIcon`），放在 `bg-muted` 底上。
- 列表虚拟化，滚到底自动加载下一页；拖动列表时收起键盘。

**状态**：

- 搜索中（首页）：8 行骨架（48pt 方块 + 两条文字条）。
- 无结果：距顶栏 64pt 居中，“没有找到“关键词”的相关结果” 14pt `muted-foreground`，下方 8pt“换个关键词或来源试试” 12pt 40%。
- 出错：同位置一行 `destructive` 文字 + “重试”按钮。加载更多失败在列表底部同样一行。
- 没有支持搜索的来源：居中提示“还没有可搜索的来源，前往「我的」添加”。
- 只在回车 / 点历史 / 切换类型时请求，不做边输入边搜。

### 3.9 “我的”页

“我的” Tab 根页面，管理来源、插件和应用本身；喜欢、聚合歌单、下载属于“音乐库” Tab（MB-04）。

**身份**：已连接 GitHub 同步时，头像 = GitHub 头像，名称 = GitHub 用户名；未连接时，头像 = 应用图标，名称 = “Haiku”。副标题为同步状态（“已同步 · 2 分钟前” / “未开启同步”）。

**展开头部**（列表 header 的一部分，随滚动离开）：

- 距状态栏 24pt（安全区 + 24pt）开始，左右 20pt，整行高 64pt。
- 64pt 圆形头像 · 16pt · 文字列（名称 20pt semibold / 下方 4pt 副标题 13pt `muted-foreground`，各自单行省略）· 右侧 16pt 右箭头 `muted-foreground` 60%。整行点进“同步与备份”。
- 头部下 28pt 开始第一组。不显示喜欢/歌单/来源数量。

**折叠顶栏**（吸顶，绝对定位盖在列表上，只有顶栏本体拦截点击）：

- 高 = 安全区 + 60pt：内容行 44pt，上留 8pt、下留 8pt，和状态栏之间有呼吸感，不贴着。
- 内容靠左，左右 20pt：36pt 圆形头像 · 12pt · 文字列（名称 15pt semibold / 下方 1pt 副标题 11pt `muted-foreground`），右侧无按钮。整行点按同样进入“同步与备份”。
- 背景：玻璃背板（`glassMaterial`）+ 底部 hairline。

**滚动联动**（全部用原生滚动值 `interpolate`，不经 JS；减少动态效果时只做透明度）：

| 滚动区间 | 变化 |
|---|---|
| 0 → 48pt | 展开头部的头像与文字透明度 1→0，整体缩放 1→0.96（以左侧为原点） |
| 24 → 64pt | 顶栏背板与 hairline 透明度 0→1 |
| 40 → 80pt | 折叠内容透明度 0→1，同时从下方 8pt 上移到原位 |

反向滚动按原路退回。两种状态不同时完整出现，避免头像重影。

**分组**（§3.11 分组列表）：

- 组“插件”：组标题行右侧有“管理”文字按钮（12pt `primary`，命中区 44pt），点进“来源与插件”。卡片内边距 12pt，仅展示已登录且非刮削的插件，以圆形图标按钮自动换行排列，间距 8pt：
  - 32pt 圆形底（`mobile-chip-surface`，`hitSlop` 补到 44pt），居中 24pt 圆形 logo（`objectFit: cover`），不显示名称；已停用的插件整体 40% 不透明。
  - 点图标进入该插件的详情页（§3.10.1）。
  - 没有插件时，卡片里是一行 13pt `muted-foreground`“还没有插件”+ 右侧“导入”文字按钮；已安装但无符合条件的插件时显示“暂无已登录插件”。
- 组“设置”：外观 · 播放 · 歌词 · 下载 · 存储 · 同步与备份；组“其他”：诊断 · 关于。
- 设置与其他组的行**带图标但没有背景**：行左 20pt 线性图标，`foreground` 70%，图标与标题间 14pt，hairline 从标题起点开始。图标：外观 `palette`、播放 `play`、歌词 `captions`、下载 `download`、存储 `folder`、同步与备份 `sync`、诊断 `code`、关于 `music`；“来源与插件”行用 `plug`。
- 底部留 `tabBarClearance`。

### 3.10 设置页

每个设置是推入“我的”导航栈的一页，**不用系统标题栏**，用 §3.11 的 `NavBar`。内容为 §3.11 分组列表，全部控件用 §3.11 的自绘组件。能力与桌面设置对齐，文案、默认值、校验与桌面一致。桌面专属项不显示：快捷键、菜单栏/桌面/媒体中心歌词、AI 逐字歌词、应用图标切换。

- **外观**：组“外观模式”分段控件（浅色 / 深色 / 跟随系统）。组“主题色”网格（见下）。组“主题”选择行；组“装饰”开关“歌单字符云”。
  - **主题色网格**：卡片内边距 16pt，每行 4 个，等分列宽，行间距 16pt，不横滑。色点 36pt 圆。选中：外圈 2pt **同色**描边，与色点之间留 3pt `mobile-group-surface` 色间隙（总直径 46pt，色点位置不变、不挤动布局），色点中心 16pt 白色勾。未选中无描边。
- **播放**：组“播放”开关“播放时保持屏幕常亮”；组“声音”响度均衡、单声道、左右平衡（滑块）、声场宽度（滑块）；组“均衡器”启用、预设（选择）、前级增益（滑块）、自动前级增益；10 段增益：一张卡片里横排 10 根竖向滑块（高 140pt，自绘，规格同 §3.11 滑块转 90°），频点标签 10pt `muted-foreground`；组外一行“恢复默认音效”（`destructive` 文字行）。
- 其余分类（歌词、下载、存储、同步与备份、来源与插件、诊断、关于）的分组与行保持 MB-05a 的内容，只换成 §3.11 的组件与样式。

### 3.10.1 来源与插件、插件详情

**来源与插件（列表页）**：NavBar 标题“来源与插件”，右侧“导入”。一个组卡片，每个插件一行 60pt：32pt logo（圆角 8pt）· 12pt · 名称 14pt medium / 下方 2pt“v1.2.0 · 推荐 搜索 歌词”12pt `muted-foreground` 单行 · 右侧开关。logo 左缘与返回箭头、开关右缘与“导入”右缘都对齐 `mobile-content-edge`。点行（开关以外）进入详情。

**插件详情**：

- NavBar 无标题，滚过头部名称后标题淡入（同“我的”折叠逻辑，原生插值）。
- **头部**（不放卡片，左右 28pt，距 NavBar 8pt）：64pt logo（圆角 16pt，0.5pt `border` 描边）· 16pt · 文字列：名称 20pt semibold、下方 4pt“作者 · v版本”12pt `muted-foreground`。头部下 12pt 一行能力 chip（高 24pt、`mobile-group-surface` 底、11pt `muted-foreground`、左右 10pt、间距 6pt，自动换行）：推荐 / 搜索 / 歌词 / 电台 等按 capabilities 显示。有描述时 chip 下 12pt 显示，13pt `muted-foreground`，行高 19pt，最多 3 行，点按展开。
- **状态卡**（头部下 24pt，组卡片）：第一行“启用” + 开关；未启用时下面的组整体 40% 不透明且不可交互。
- **组“账户”**：已登录：一行 36pt 圆形头像 · 昵称 14pt medium / “已登录” 12pt `muted-foreground` · 右侧“退出”文字按钮（`destructive`）。未登录：一行说明 + 下方 12pt 全宽主按钮“登录”，点按弹 Sheet 选择登录方式（Cookie / 手机号 / 扫码 / 网页），各方式各自推入一页，输入框与按钮用 kit。
- **组“参数”**：插件字段按类型渲染为文本输入行 / 开关行 / 选择行；有改动时 NavBar 右侧出现“保存”。
- **组“后台任务”**：每个任务一行：名称 + 下次运行时间副标题 + 开关。
- **组“信息”**：插件 ID、来源（文件或 URL，单行中间省略）、安装时间，值可长按复制。
- 最底下单独一组：“删除插件”（`destructive` 居中行），ConfirmSheet 确认。
- 没有某组数据时整组不显示。

### 3.11 手机组件规范

手机端**不使用任何系统默认外观的控件**（Material 3 / UIKit 默认样式都不行）：开关、滑块、分段、选择、输入框、按钮、弹层、标题栏全部按下面自绘，风格对齐底栏与发现页——颜色素净、克制、留白充分、不拥挤。只用这些颜色：`foreground`、`muted-foreground`、`primary`、`primary-foreground`、`border`、`muted`、`background`、`mobile-group-surface`、`destructive`；不为装饰加彩色底。所有横滑容器隐藏滚动条。按下反馈统一 `active:opacity-60`（行为底色 `muted`），无 hover、无水波纹。

**NavBar（子页面标题栏）**：

- 高 = 安全区 + 48pt，内容画到状态栏下。左侧 22pt 左箭头 `foreground`（无圆底），箭头可见左缘对齐 `mobile-content-edge`，命中区 44pt 向外扩；右侧按钮的可见右缘同样对齐 `mobile-content-edge`；标题 16pt semibold 居中单行，左右各让 56pt；右侧可选一个文字按钮（14pt medium `primary`）。
- 背景：页面顶部时透明；滚动 0→24pt 淡入玻璃背板（`glassMaterial`）+ hairline，原生驱动。与发现页顶栏同一实现。

**分组列表**：

- 组：左右边距 16pt，组间距 28pt。组标题在卡片上方 8pt，12pt `muted-foreground`，左缩进 12pt（与行内容对齐）。**内容边缘** `mobile-content-edge` = 组边距 16 + 行内边距 12 = 28pt：行的图标/logo 左缘、开关/箭头右缘、NavBar 返回箭头左缘与右侧按钮右缘都落在距屏幕边 28pt 的同一条竖线上。组说明在卡片下方 8pt，12pt `muted-foreground`，行高 17pt。
- 卡片：圆角 16pt，底色 `mobile-group-surface`，无描边无投影。

**表面层级**（所有主题都成立，在 `palette.ts` 里由背景推导，不写死）：

| token | 用途 | 规则 |
|---|---|---|
| `mobile-group-surface` | 分组卡片、搜索框、来源按钮、Sheet | 与 `background` 明度差至少 0.03（OKLCH L）。背景接近纯白（素色主题）时取浅灰（约 L 0.965，≈`#f3f3f3`）；其他浅色主题背景本身带色偏，取白；深色主题比背景亮一级 |
| `mobile-chip-surface` | 卡片内的 chip、卡片内的分段控件底 | 与 `mobile-group-surface` 明度差至少 0.03：卡片是灰时取 `background`（白），卡片是白时取 `muted` |

页面上不再出现“白底上的白块”。
- 行：最小高 52pt，左右内边距 12pt，上下内边距 12pt（副标题多行时行高自然撑开，分隔线不会贴字）；副标题最多 3 行，行高 17pt；右侧附件垂直居中；标题 14pt `foreground`，可选副标题 12pt `muted-foreground`（行间 2pt）。右侧值 13pt `muted-foreground`，箭头 14pt `muted-foreground` 60%，值与箭头间 4pt。行间 hairline `border` 从标题文字起点开始。可选左侧 20pt 线性图标（`foreground` 70%，无背景，与标题间 14pt）；来源/插件行用其 logo。

**开关 Switch**：34×20pt 全圆角；关：底色 `mobile-switch-off`（浅色 `foreground` 12%，深色白 18%），开：`primary`；圆钮 16pt 白色，内缩 2pt，轻投影（y 1pt、模糊 3pt、黑 15%）；切换时圆钮平移 + 底色过渡 180ms（弹簧或 ease-out），减少动态效果时直接切换。整行可点。

**滑块 Slider**：轨道高 4pt 全圆角，底 `muted`，已填充 `primary`；圆钮 18pt 白色 + 同开关的轻投影 + 0.5pt `border` 描边；命中区高 44pt。拖动时圆钮放大到 22pt。数值显示在行标题右侧，13pt `muted-foreground`，等宽数字。

**分段控件 Segmented**：高 32pt，底 `muted`，全圆角；选中块内缩 2pt，底 `mobile-group-surface` + 轻投影，200ms 滑动；文字 13pt，选中 `foreground` medium，其余 `muted-foreground`。放在组卡片内时卡片内边距 8pt。

**选择 Select**：行右侧显示当前值 + 箭头；点按弹出 §3.11 底部弹层：标题 15pt semibold 居中，选项行 48pt、左右 20pt、15pt `foreground`，选中项文字 `primary` + 右侧 18pt 勾。

**底部弹层 Sheet**（选择、确认、导入、队列共用）：顶部圆角 20pt，底色 `mobile-group-surface`，顶部 8pt 处 36×4pt `border` 色拖拽条；内容左右 20pt，底部留安全区 + 16pt；遮罩黑 30%（深色 50%），可下滑关闭。

**确认弹层 ConfirmSheet**：Sheet 内标题 16pt semibold、说明 13pt `muted-foreground`（行高 19pt）、下方 20pt 两个按钮竖排间距 8pt：确认（危险时 `destructive` 12% 底 + `destructive` 文字，否则主按钮）、取消（次按钮）。

**按钮 Button**：高 44pt 全圆角，文字 14pt medium。主：`primary` 底 + `primary-foreground`；次：`muted` 底 + `foreground`；文字按钮：无底 `primary`。禁用 40% 不透明。

**输入框 TextField**：高 44pt（多行最少 96pt），圆角 12pt，底 `muted`，无描边；聚焦时 1.5pt `primary` 50% 描边；左右内边距 14pt，文字 14pt，占位 `muted-foreground`。标签在框上方 6pt，12pt `muted-foreground`；错误信息在框下方 6pt，12pt `destructive`。

### 3.12 下拉刷新

所有可下拉刷新的列表（发现、插件歌单、详情、搜索结果）共用 `RefreshIndicator`，不用系统转圈。

- **位置**：指示器出现在页面顶栏（发现页搜索行 / NavBar）**下方**，从顶栏底边被“拉出来”；不出现在状态栏或搜索框上方。实现：列表开 `refreshIndicator={{ height: 56 }}`（NSH 改为由应用自绘），指示器是绝对定位在顶栏底边下的 56pt 高的层，内容随下拉位移；顶栏仍盖在最上面。
- **图形**：5 根竖线，宽 3pt、间距 3pt、全圆角，颜色 `primary`，整体居中。静止基准高度依次 10 / 18 / 24 / 14 / 20pt（长短不一，像均衡器）。
- **下拉中**（未到阈值）：整体透明度 0→1、每根竖线 `scaleY` 从 0.2 → 1，竖线按从左到右错开 8% 的进度依次长出，全部由原生滚动值 `interpolate`。到阈值时整体轻微弹一下（scale 1→1.08→1）。
- **刷新中**：每根竖线循环做 `scaleY` 0.35 ↔ 1 的往返，时长分别 620 / 780 / 540 / 860 / 700ms，相位错开，ease-in-out，像音乐律动；用原生循环动画，不经 JS 每帧驱动。
- **结束**：竖线一起收到 0.2 并淡出（200ms），列表回弹。
- **减少动态效果**：竖线固定在基准高度，只做透明度 0.4 ↔ 1 的慢呼吸（1.2s）。
- 无障碍：刷新中 `accessibilityLabel="正在刷新"`，`role="progressbar"`。

### 3.13 歌单页

底栏第二项「歌单」按插件来源展示歌单。来源菜单包含支持 `me.playlists` 的已启用来源，以及有本地收藏快照的来源。每个来源按远端顺序排列，再补入仅本地收藏的歌单。同一歌单只出现一次，缓存提供缺失的封面、简介与曲目数。

- 顶栏沿用发现页的吸顶搜索框和来源按钮。“筛选歌单”实时匹配标题、创建者、简介和副标题，忽略大小写与首尾空白。切换来源保留筛选词，回到列表顶部。键盘搜索键或拖动列表可收起键盘。
- 顶栏下 4pt 将来源名和计数排在同一基线上，左右各留 20pt。右侧以等宽数字显示总数或“匹配数 / 总数”。同时有自建和收藏歌单时，下方 8pt 显示“全部 / 自建 / 收藏”。卷首和列表之间留 12pt。
- 虚拟列表每行高 108pt，左侧留 20pt，右侧贴屏。上下行直接拼接，由封面和色带的色差区分。首行左上角、末行左下角各裁 14pt 圆角，单行结果同时裁两个角。
- 108pt 方形封面撑满行高，右缘 28pt 逐渐融入横向色带。`core.coverSky` 从 512px 封面提取浅色、深色模式各自的主色，`playlistBandPalette` 在 OKLCH 中生成从封面向右加深的色带。封面待取色或缺失时按歌单 ID 显示稳定的微染灰色。取色结果在 Rust 和前端各缓存最多 128 项。
- 封面右下角 54×24pt 的斜边梯形套标显示当前结果中的两位序号。套标和关键词高亮共用从封面派生的亮色。右侧白字显示标题、创建者和简介，底部等宽字按可用字段显示曲目数、播放量、归属、年份和离线状态。
- 点色带进入详情。行尾右下角的 28pt 播放按钮独立响应，命中区 44pt，按来源顺序播放整张歌单并记录历史。首次加载显示五条同尺寸骨架，下拉刷新保留现有列表。登录、重试和清除筛选操作出现在对应状态中。

## 4. 交互与视觉

- 触控优先：点击区域不小于 44pt；没有 hover；按下反馈用 `active:`（透明度或轻微缩放）。
- 同一套主题与品牌色；手机专用几何（行高、封面尺寸、边距）以 `mobile-*` token 加进 `src/ui/theme/haiku.json`，页面里不写魔法数。
- 列表一律虚拟化（`List` / Rust `TrackList`）；高频数据（进度、歌词）只在 Rust 组件内绑定，和桌面一致。
- 设计细则遵循 nsh-design-guides 中 Mobile 一节；与 `src/ui/STANDARDS.md` 冲突时，手机端以本文件为准（STANDARDS 是桌面标准）。

## 5. Rust 侧

- 用 cfg 区分平台：`#[cfg(any(target_os = "android", target_os = "ios"))]` 为手机。桌面专属模块（菜单栏、桌面歌词、全局快捷键、剪贴板 arboard、AI 歌词 ASR worker、macOS 原生组件）在手机上不编译。
- **导出面保持一致**：TS 类型由 Rust 生成，导出在不同平台上消失会让 TSX 类型分叉。桌面专属导出在手机上保留签名，返回 `CAPABILITY_UNSUPPORTED` 或什么都不做。
- **数据根**：手机没有 `HOME`，数据根取应用沙盒目录（由 NSH 提供的应用数据路径，经 `native/app` 传给 `haiku-store`），领域 crate 不依赖 NSH。
- **音频**：`rodio`/`cpal` 在 Android 走 oboe（需要 NDK 的 C++ 工具链与 cmake），iOS 走 AudioUnit。
- **系统媒体中心与后台播放**（§5.1）。

### 5.1 媒体中心与后台播放

只用 NSH 公开的扩展点，不改 NSH：`nsh.json` 的 `android.permissions`、`android.libraries`（jar/aar/dex）、`ios.infoPlist`，以及 crate `Cargo.toml` 的 `[package.metadata.nsh]`（声明 Android service / receiver / meta-data）。

- **播放仍在 Rust**。Java / Objective-C 只做两件事：把状态报给系统、把系统事件（按键、焦点、打断、拔耳机）转回 Rust。全程不经过 JS。
- **共享状态层**：从 `native/app/src/platform/media.rs`（macOS）抽出跨平台的“媒体会话状态”：标题、歌手、专辑、时长、封面、播放中、位置 + 时间戳、能否上一首/下一首。三个平台后端都订阅它；macOS 行为不变。
- **不定时推进度**：只在播放/暂停、seek、切歌、缓冲开始/结束时上报“位置 + 上报时刻 + 速度（0 或 1）”，由系统推算进度条。
- **封面**：Rust 内取封面并缩到 512px，按曲目缓存一份，同一首不重复处理。
- **系统事件 → Rust 播放器**：play / pause / toggle / next / previous / seek / stop。

**Android**

- Java 代码放 `android/java/`（`HaikuPlaybackService`、会话回调、焦点和拔耳机广播），`scripts/build-android-jar.sh` 用 `javac` + `android.jar` 编成 `android/libs/haiku-media.jar`，jar 提交进仓库，经 `android.libraries` 打包；调用 Rust 的方法用 `native` 声明，Rust 侧用 `jni` 注册。
- 前台服务（`foregroundServiceType="mediaPlayback"`）：开始播放时进入前台；暂停后保持 10 分钟再退出前台，停止或队列清空时立即结束。服务在 `native/app/Cargo.toml` 的 `[package.metadata.nsh]` 里声明。
- 用框架自带的 `android.media.session.MediaSession` 与 `Notification.MediaStyle`（不引入 androidx/media3）：锁屏、下拉面板媒体卡片、蓝牙/车机/线控。通知渠道“正在播放”，低重要级、无声音。Android 13+ 首次播放时请求通知权限，拒绝也不影响播放。
- 音频焦点：开始播放时申请 `AUDIOFOCUS_GAIN`（usage media，content music）。永久失去 → 暂停；短暂失去 → 暂停，恢复焦点后若是因此暂停的则继续；可降音量 → 音量降到 20%，恢复后还原。`ACTION_AUDIO_BECOMING_NOISY`（拔耳机、蓝牙断开）→ 暂停。
- 播放中持有 `PARTIAL_WAKE_LOCK` 和 Wi-Fi 锁（高性能模式），暂停立即释放。
- 权限：`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`WAKE_LOCK`。

**iOS**

- `ios.infoPlist` 加 `UIBackgroundModes: ["audio"]`。
- `AVAudioSession` category `.playback`（mode default），开始播放时激活。
- `MPNowPlayingInfoCenter` 写信息与封面，`MPRemoteCommandCenter` 注册 play / pause / toggle / next / previous / changePlaybackPosition。
- 打断通知：开始 → 暂停；结束且带 `shouldResume` → 继续。路由变化原因 `oldDeviceUnavailable` → 暂停。
- 实现用 `objc2` 系列 crate，代码在 `native/app/src/platform/media_ios.rs`。

**后台连续性**：应用进后台后，NSH 可能停掉 JS 和渲染，但播放线程、曲目结束后自动切下一首、预取下一首都必须完全在 Rust 里完成。

**验证**：开发宿主（`nsh run`）不带我们的清单项，后台与媒体卡片要用 `nsh package --target android --run`（iOS 同理）装成独立应用后看。

## 6. 运行

```sh
nsh run --target android   # 已启动的模拟器（arm64）
nsh run --target ios
```

在仓库根目录运行以下命令，可直接用 macOS 原生窗口预览 `MobileShell` 和玻璃底栏。窗口初始大小为 390×844 pt，使用 Mac 的系统材质和安全区。

```sh
nsh run MobilePreview.tsx --target macos --window-size 390x844
```

## 7. 里程碑

| 编号 | 内容 |
|---|---|
| MB-01 | Android 能编译运行；入口分流；MobileShell（TabBar + 导航栈）；发现页（首页推荐流） |
| MB-02 | 迷你播放条、全屏播放页、后台播放与媒体通知 |
| MB-03 | 搜索、详情页（歌单/专辑/歌手） |
| MB-04 | 音乐库、歌单、下载 |
| MB-05 | 我的：来源与插件、设置 |
