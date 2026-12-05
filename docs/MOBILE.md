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
| `src/mobile/` | `MobileShell.tsx`、`tabs.ts`（移动端路由与来源实体映射）、`pages/`（手机屏幕）、`ui/`（手机组件） | 共享层、`nsh`、`nsh/base`、`nsh/mobile` |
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

### 3.1 首页与导航

首页保留推荐、歌单、分类、收藏四个已挂载的列表。顶部页签等宽，栏高 38pt，`hitSlop` 向下补足 44pt 触控区。选中文字背后是一枚 28pt 高的透明磨砂胶囊。底色取主题前景色，浅色模式约 6% 不透明度，深色模式约 8%。一物理像素的淡描边与轻投影勾出轮廓，展开时透出页面底色，吸顶时透出磨砂背板。切换页签时胶囊在原生动画中横移 200ms，开启减少动态效果时直接就位。详情、搜索和设置共用一个 NavStack，返回首页后继续显示原页签和滚动位置。系统返回键由 NavStack 处理。

### 3.2 首页顶栏

首页从状态栏延伸到列表底部，共用主题背景 `bg-background`。列表在顶部时，搜索行与页签行的背板透明。搜索行位于顶部安全区下方，高 56pt。36pt 搜索胶囊左侧进入搜索，右侧头像切换首页来源。右侧的 20pt 设置齿轮进入「我的」，距搜索胶囊和屏幕右缘各 20pt，与页签和内容的右边界对齐。`hitSlop` 向四周各扩 12pt，点击区为 44×44pt。推荐、歌单、分类都读取同一来源。收藏读取本机资料库。

每个列表的首部预留顶部安全区、56pt 搜索行和 38pt 页签行的总高度。上滑前 56pt 时，两行跟随内容等距上移，搜索行在状态栏下沿裁切。之后页签固定在状态栏下方。内容继续上移的 24pt 内，覆盖状态栏和页签行的磨砂背板与底部分隔线从透明渐显。回滚时沿原路展开。

四个页签各自保留 `List.scrollValue`。顶栏平移和背板透明度由当前页签的原生插值驱动。推荐和歌单的刷新指示器沿同一位移贴在页签行下方。

### 3.3 发现页书架

搜索入口和来源导航（§3.2）之下，按来源返回的顺序逐个排书架。字号和间距统一取 §3.4 的刻度。

| 书架 | 判定 | 样式 |
|---|---|---|
| 精选大卡 | `kind === "entries"` 中可播放的条目（playlist / radio / album / toplist / program） | 横滑大卡，见下 |
| 快捷入口 | `kind === "entries"` 中其余条目（如分类） | 大卡下方一行横滑胶囊：高 30pt，`bg-muted`，13pt 文字，左右内边距 12pt，间距 8pt |
| 歌曲 | `kind === "tracks"`，非 feed | 横向分页的三行歌曲卡，见下 |
| 卡片 | 其余 kind（歌单、专辑、歌手、榜单……） | 横滑方形卡：封面 128pt、圆角 14pt，封面下 8pt 是标题 13pt medium 两行（行高 18pt）；歌手封面为圆形；榜单不显示标题 |
| 瀑布流 | `layout === "feed"` | 双列网格，封面圆角 14pt，封面下 8pt 是标题 13pt medium 单行，歌手 11pt；行间距 20pt |

所有书架封面都带一层轻投影（`mobile-cover-shadow`，卡片 y 5pt / 模糊 16pt，大卡 y 10pt / 模糊 24pt），投影挂在外层不裁切的框上，封面自己只负责裁圆角。平面封面贴在平面背景上会显得像贴纸，投影让它浮起来。

**书架标题**：书架之间留 32pt，标题行高 28pt，标题与内容之间 12pt。标题 18pt semibold `foreground` 单行省略。有 `more` 时右侧是一枚 28pt 高的 `bg-muted` 胶囊：“更多”（12pt `muted-foreground`）+ 右箭头（14pt），左右内边距 10pt。页面第一个书架若是精选大卡，不显示标题，大卡在顶栏下方 12pt。实测顶栏下内边距 12pt 加这 12pt，搜索框底到大卡顶约 24pt；它比“大卡底到下一书架标题”（32pt + 标题行内留白，约 36pt）略紧，比例约 2:3：搜索框是轻量元素，与紧随其后的内容应比书架之间更亲密，又不至于贴住。

**精选大卡**：

- 宽 156pt，高 198pt（高宽比 ≈ √φ），圆角 18pt，卡间距 12pt；左侧对齐页面边距，一屏露出约 2.3 张，提示可横滑。
- 封面铺满。上下各叠一层由深到透明的渐变（上 36%、下 72% 高度），保证白字可读；圆角内侧再压一道 1pt `mobile-hero-edge` 描边，勾出封面轮廓。
- 左上：类型标签做成 22pt 高的磨砂胶囊（`mobile-hero-pill` 底 + `backdrop-filter`），11pt medium `cover-foreground`，左右内边距 8pt。类型是这张卡片的属性，胶囊让它读作标签而不是标题的一部分。
- 左下：标题 16pt semibold `cover-foreground`，最多两行（行高 21pt），内边距 14pt，右侧给播放按钮留出位置。
- 右下：36pt 白色圆形播放按钮（图标 18pt，`mobile-hero-play-icon` 色），距卡边 14pt，`hitSlop` 补到 44pt。
- 点卡片：电台直接开播，其余进入详情。点播放按钮：电台开播；集合取全部曲目后顺序播放。请求中按钮半透明并禁用。

**歌曲书架**：

- 每列三行，列宽 = 屏幕宽 − 页面左边距 − 32pt，下一列露出约 12pt 以上；按列吸附分页，列间距 12pt。
- 每列是一张圆角 20pt 的 `mobile-group-surface` 卡片，上下内边距 6pt，行左右内边距 12pt。歌曲书架是横向分页的，底色卡片让“这一屏三首”读作一个整体，翻页时也看得出边界。
- 行高 64pt，行间无分隔线：48pt 方形封面（圆角 6pt）· 12pt · 文字列 · 右侧 44pt 播放图标区（18pt 图标，`muted-foreground`）。
- 文字列（行间 2pt）：标题 14pt medium `foreground` 单行；歌手 12pt `muted-foreground` 单行。有音质时，音质小标签（10pt，`bg-muted` 胶囊，内边距 5pt×1pt）放在歌手前面同一行，间距 6pt，不再单占一行。
- 正在播放的那首标题用 `primary`。点整行：从这首开始，以整个书架为队列播放。

**加载与错误**：首次加载时画骨架（两张 `bg-muted` 大卡 + 一张歌曲卡里的三行占位，尺寸同实物），不显示“正在加载”文字。播放等操作失败时，在出错的书架下方显示一行 `destructive` 文字。

**虚拟化**：外层是一个纵向 `List`。非 feed 书架各占一行，feed 书架按两项一行拆开；横滑书架内部也是虚拟化的横向 `List`。页面顶部那些较重的横滑书架放在 `List` 的 header 里只建一次，feed 行参与回收（与桌面首页同样的做法）。

### 3.4 字号与留白刻度

页面只用下面这些值，不另造。间距 12 · 20 · 32 相邻比约 φ，书架标题 18 与说明文字 11 之比约 φ；层级靠字重和颜色拉开，不靠放大字号。

| 用途 | 值 |
|---|---|
| 页面左右边距 | 20pt |
| 书架之间 / 书架标题到内容 / 卡片间距 | 32 / 12 / 12pt |
| 书架标题 | 18pt semibold |
| 搜索占位、大卡标题 | 15pt / 16pt（大卡 semibold） |
| 歌名 | 14pt medium |
| 瀑布流标题、卡片标题、快捷入口 | 13pt（卡片标题 medium） |
| 歌手、“更多” | 12pt |
| 大卡类型、瀑布流歌手 | 11pt |
| 音质标签 | 10pt |

### 3.5 迷你播放条

有当前曲目时显示悬浮胶囊，距底部安全区 8pt，高 52pt。点封面或歌名打开正在播放，播放、下一首和队列各有独立触控区。各列表随播放条可见状态调整底部避让。

### 3.6 歌单详情

来源实体和本地歌单共用单封面渐变页头与虚拟曲目行。来源歌单可播放全部、存入本地和收藏。专辑、榜单、歌手按来源能力展示。来源歌单页头的曲目数紧随标题末字，操作行上下各留 16pt。歌曲行至少高 72pt，14pt 序号不补零，左缘与页头对齐。序号列宽 28pt，接 46pt 封面，再留 12pt 显示歌名和歌手。歌名最多两行，行尾的更多按钮提供加入队列和喜欢操作。歌曲抽屉支持下一首播放、保存到本地歌单、下载与打开队列。本地歌单另有管理和移除操作。

### 3.7 正在播放页

封面页和歌词页整页横向翻页，顶栏固定。封面页底部是歌名、喜欢、进度和播放控件；歌词页顶部是歌名、歌手和喜欢，其余空间给歌词，右下角一个播放/暂停按钮。封面满幅显示，一直画到自己的边缘。整页底色是一条只随高度变化的纵向渐变：四个停止点取自封面自己的上下边缘（各取最外侧 2%–6% 的一带），色相沿用各自的边缘色，彩度取边缘与整张封面中较大的一个，再各自向浅顶、深底外扩至多 0.4 个 OKLab 明度单位；封面顶边本来就是天空的封面能一路拉到浅顶，深色封面则停在半路，扩展色始终是图像的一部分而不是盖在上面的雾。渐变在 OKLab 里插值，浅到近黑的大跨度也能均匀过渡。两个内侧停止点取边缘一带的中位数而不是均值：边缘上的 logo 或版权字会把均值拉向白色，渐变就会在封面边上留下一条浅带。歌词页没有封面可溶，重复整条渐变只会剩一片说不清来源的水洗，所以它在封面本该占的高度内降到渐变的深端，其后整页停在深端，歌词压在稳定的深底上；页顶到封面上缘这一段与封面页完全相同，两页共用的顶栏因此只面对一种表面。因为顶浅底深，墨色按元素所在位置分别取：顶栏、歌名信息、播放控件、歌词各有自己的墨色 token。进度、歌词滚动与逐字高亮由 Rust 驱动。迷你播放条与全屏播放器打开同一份虚拟队列，当前曲目用整行底色与强调文字标识。

### 3.8 搜索页

搜索结果页默认查询全部来源。输入框末尾有清除按钮。按提交的关键词和插件能力加载结果，各来源预览前两项。来源标题行右侧的箭头打开该来源的分页列表，「全部来源」回到分组。用户可切换曲目、歌手、专辑、歌单或节目。历史词以胶囊显示，「管理」支持单条删除与清空。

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

- 「设置」采用两列卡片，依次为外观、播放、歌词和下载。每张卡片的 14pt 标题与 12pt 状态值同排时底部对齐。
- 「资料与来源」包含来源与插件、存储、同步与备份。「应用」包含诊断和关于。各组与双列卡片共用 20pt 页面边距。

### 3.10 设置页

每个设置是推入“我的”导航栈的一页，**不用系统标题栏**，用 §3.11 的 `NavBar`。内容为 §3.11 分组列表，全部控件用 §3.11 的自绘组件。能力与桌面设置对齐，文案、默认值、校验与桌面一致。桌面专属项不显示：快捷键、菜单栏/桌面/媒体中心歌词、AI 逐字歌词、应用图标切换。

- **外观**：组“外观模式”分段控件（浅色 / 深色 / 跟随系统）。组“主题色”网格（见下）。组“主题”选择行；组“装饰”开关“歌单字符云”。
  - **主题色网格**：卡片内边距 16pt，每行 4 个，等分列宽，行间距 16pt，不横滑。色点 36pt 圆。选中：外圈 2pt **同色**描边，与色点之间留 3pt `mobile-group-surface` 色间隙（总直径 46pt，色点位置不变、不挤动布局），色点中心 16pt 白色勾。未选中无描边。
- **播放**：组“播放”开关“播放时保持屏幕常亮”；组“声音”响度均衡、单声道、左右平衡（滑块）、声场宽度（滑块）；组“均衡器”启用、预设（选择）、前级增益（滑块）、自动前级增益；10 段增益：一张卡片里横排 10 根竖向滑块（高 140pt，自绘，规格同 §3.11 滑块转 90°），频点标签 10pt `muted-foreground`；组外一行“恢复默认音效”（`destructive` 文字行）。
- 其余分类（歌词、下载、存储、同步与备份、来源与插件、诊断、关于）的分组与行保持 MB-05a 的内容，只换成 §3.11 的组件与样式。

### 3.10.1 来源与插件、插件详情

**来源与插件（列表页）**：NavBar 标题“来源与插件”，右侧“导入”展开锚定菜单。选择 ZIP、TypeScript 文件或本地目录直接打开系统选择器；选择 HTTPS URL 打开地址表单。一个组卡片，每个插件一行 60pt：32pt logo（圆角 8pt）· 12pt · 名称 14pt medium / 下方 2pt“v1.2.0 · 推荐 搜索 歌词”12pt `muted-foreground` 单行 · 右侧开关。logo 左缘与返回箭头、开关右缘与“导入”右缘都对齐 `mobile-content-edge`。点行（开关以外）进入详情。

**插件详情**：

- NavBar 无标题，滚过头部名称后标题淡入（同“我的”折叠逻辑，原生插值）。
- **头部**（不放卡片，左右 28pt，距 NavBar 8pt）：64pt logo（圆角 16pt，0.5pt `border` 描边）· 16pt · 文字列：名称 20pt semibold、下方 4pt“作者 · v版本”12pt `muted-foreground`。头部下 12pt 一行能力 chip（高 24pt、`mobile-group-surface` 底、11pt `muted-foreground`、左右 10pt、间距 6pt，自动换行）：推荐 / 搜索 / 歌词 / 电台 等按 capabilities 显示。有描述时 chip 下 12pt 显示，13pt `muted-foreground`，行高 19pt，最多 3 行，点按展开。
- **状态卡**（头部下 24pt，组卡片）：第一行“启用” + 开关；未启用时下面的组整体 40% 不透明且不可交互。
- **组“账户”**：已登录：一行 36pt 圆形头像 · 昵称 14pt medium / “已登录” 12pt `muted-foreground` · 右侧“退出”文字按钮（`destructive`）。未登录：一行说明 + 下方 12pt 全宽主按钮“登录”，单一方式直接进入登录页，多种方式从按钮旁的菜单选择后进入对应登录页，输入框与按钮用 kit。
- **组“参数”**：插件字段按类型渲染为文本输入行 / 开关行 / 选择行；有改动时 NavBar 右侧出现“保存”。
- **组“后台任务”**：每个任务一行：名称 + 下次运行时间副标题 + 开关。
- **组“信息”**：插件 ID、来源（文件或 URL，单行中间省略）、安装时间，值可长按复制。
- 最底下单独一组：“删除插件”（`destructive` 居中行），ConfirmSheet 确认。
- 没有某组数据时整组不显示。

### 3.11 手机组件规范

手机端**不使用任何系统默认外观的控件**（Material 3 / UIKit 默认样式都不行）：开关、滑块、分段、选择、输入框、按钮、弹层、标题栏全部按下面自绘，风格对齐首页——颜色素净、克制、留白充分、不拥挤。只用这些颜色：`foreground`、`muted-foreground`、`primary`、`primary-foreground`、`border`、`muted`、`background`、`mobile-group-surface`、`destructive`；不为装饰加彩色底。所有横滑容器隐藏滚动条。按下反馈统一 `active:opacity-60`（行为底色 `muted`），无 hover、无水波纹。

**NavBar（子页面标题栏）**：

- 高 = 安全区 + 48pt，内容画到状态栏下。左侧 22pt 左箭头 `foreground`（无圆底），箭头可见左缘对齐 `mobile-content-edge`，命中区 44pt 向外扩；右侧按钮的可见右缘同样对齐 `mobile-content-edge`；标题 16pt semibold 居中单行，左右各让 56pt；右侧可选一个文字按钮（14pt medium `primary`）。
- 背景：页面顶部时透明；滚动 0→24pt 淡入玻璃背板（`glassMaterial`）+ hairline，原生驱动。首页使用同一背板，淡入区间见 §3.2。

**分组列表**：

- 设置区块左右各留 20pt（`mobile-group-inset`），组间距 21pt。普通表单、虚拟列表的表头与行、声明正文共用这条边界。组标题在卡片上方 8pt，左右缩进 8pt。组说明在卡片下方 8pt，12pt `muted-foreground`，行高 17pt。
- 卡片：圆角 16pt，底色 `mobile-group-surface`，无描边无投影。

**表面层级**（所有主题都成立，在 `palette.ts` 里由背景推导，不写死）：

| token | 用途 | 规则 |
|---|---|---|
| `mobile-group-surface` | 分组卡片、搜索框、来源按钮、Sheet | 与 `background` 明度差至少 0.03（OKLCH L）。背景接近纯白（素色主题）时取浅灰（约 L 0.965，≈`#f3f3f3`）；其他浅色主题背景本身带色偏，取白；深色主题比背景亮一级 |
| `mobile-chip-surface` | 卡片内的 chip、卡片内的分段控件底 | 与 `mobile-group-surface` 明度差至少 0.03：卡片是灰时取 `background`（白），卡片是白时取 `muted` |

页面上不再出现“白底上的白块”。
- 行：最小高 52pt，左右内边距 12pt，上下内边距 12pt（副标题多行时行高自然撑开，分隔线不会贴字）；副标题最多 3 行，行高 17pt；右侧附件垂直居中；标题 14pt `foreground`，可选副标题 12pt `muted-foreground`（行间 2pt）。右侧值 13pt `muted-foreground`，箭头 14pt `muted-foreground` 60%，值与箭头间 4pt。行间 hairline `border` 从标题文字起点开始。可选左侧 20pt 线性图标（`foreground` 70%，无背景，与标题间 14pt）；来源/插件行用其 logo。

**开关 Switch**：46×20pt 全圆角；关：底色 `mobile-switch-off`（浅色 `foreground` 12%，深色白 18%），开：`primary`；滑钮 27×17pt 白色，内缩 1.5pt，轻投影（y 1pt、模糊 3pt、黑 15%）；切换时圆钮平移 + 底色过渡 180ms（弹簧或 ease-out），减少动态效果时直接切换。整行可点。

**滑块 Slider**：轨道高 4pt 全圆角，底 `muted`，已填充 `primary`；圆钮 18pt 白色 + 同开关的轻投影 + 0.5pt `border` 描边；命中区高 44pt。拖动时圆钮放大到 22pt。数值显示在行标题右侧，13pt `muted-foreground`，等宽数字。

**分段控件 Segmented**：高 32pt，底 `muted`，全圆角；选中块内缩 2pt，底 `mobile-group-surface` + 轻投影，200ms 滑动；文字 13pt，选中 `foreground` medium，其余 `muted-foreground`。放在组卡片内时卡片内边距 8pt。

**选择 Select**：行尾显示当前值和向下箭头。点按在行尾展开液态玻璃菜单，选项高 44pt，左右内边距 12pt，当前项用浅主题色底、主题色文字和勾选标记。长菜单可滚动。“导入”和日志“操作”等短操作列表使用同款菜单。

**底部弹层 Sheet**（用于输入表单、多条件筛选、管理面板、操作确认和队列）：顶部圆角 20pt，底色 `mobile-group-surface`，顶部 8pt 处 36×4pt `border` 色拖拽条；内容左右 20pt，底部留安全区 + 16pt；遮罩黑 30%（深色 50%），可下滑关闭。

**确认弹层 ConfirmSheet**：Sheet 内标题 16pt semibold、说明 13pt `muted-foreground`（行高 19pt）、下方 20pt 两个按钮竖排间距 8pt：确认（危险时 `destructive` 12% 底 + `destructive` 文字，否则主按钮）、取消（次按钮）。

**按钮 Button**：高 44pt 全圆角，文字 14pt medium。主：`primary` 底 + `primary-foreground`；次：`muted` 底 + `foreground`；文字按钮：无底 `primary`。禁用 40% 不透明。

**输入框 TextField**：高 44pt（多行最少 96pt），圆角 12pt，底 `muted`，无描边；聚焦时 1.5pt `primary` 50% 描边；左右内边距 14pt，文字 14pt，占位 `muted-foreground`。标签在框上方 6pt，12pt `muted-foreground`；错误信息在框下方 6pt，12pt `destructive`。

### 3.12 下拉刷新

所有可下拉刷新的列表（发现、插件歌单、详情、搜索结果）共用 `RefreshIndicator`，不用系统转圈。

- **位置**：指示器出现在页面顶栏（首页页签行 / 子页面顶栏）**下方**，从顶栏底边被“拉出来”；不出现在状态栏或搜索框上方。实现：列表开 `refreshIndicator={{ height: 56 }}`（NSH 改为由应用自绘），指示器是绝对定位在顶栏底边下的 56pt 高的层，内容随下拉位移；顶栏仍盖在最上面。
- **图形**：5 根竖线，宽 3pt、间距 3pt、全圆角，颜色 `primary`，整体居中。静止基准高度依次 10 / 18 / 24 / 14 / 20pt（长短不一，像均衡器）。
- **下拉中**（未到阈值）：整体透明度 0→1、每根竖线 `scaleY` 从 0.2 → 1，竖线按从左到右错开 8% 的进度依次长出，全部由原生滚动值 `interpolate`。到阈值时整体轻微弹一下（scale 1→1.08→1）。
- **刷新中**：每根竖线循环做 `scaleY` 0.35 ↔ 1 的往返，时长分别 620 / 780 / 540 / 860 / 700ms，相位错开，ease-in-out，像音乐律动；用原生循环动画，不经 JS 每帧驱动。
- **结束**：竖线一起收到 0.2 并淡出（200ms），列表回弹。
- **减少动态效果**：竖线固定在基准高度，只做透明度 0.4 ↔ 1 的慢呼吸（1.2s）。
- 无障碍：刷新中 `accessibilityLabel="正在刷新"`，`role="progressbar"`。

### 3.13 歌单、分类与收藏

歌单页顶部不再放第二层筛选页签，列表首行仅展示歌单数量，来源同时存在自建与收藏时行尾提供轻量筛选入口，点按弹出锚定式液态玻璃 `Popover` 菜单切换全部、自建、收藏（首页搜索框中的来源切换菜单共用同一套液态玻璃弹出表面与选中态内边距）。98pt 高的行内，76pt 方形封面遮住部分黑胶唱片，封面左上角斜挂一枚 `-11°` 微出界纸签标明「自建」或「收藏」，歌单名称为 15pt semibold，行尾保留独立的整单播放按钮。

分类页按来源分组排列双列网格；进入分类后分页读取歌单。不支持分类时显示来源能力提示。

收藏页从首页顶栏下方直接展示本地歌单与喜欢列表，每行显示曲目数与来源数。封面取自曲目，有四张时拼为四宫格。右下角的 44pt 圆形加号按钮用于新建歌单，距右边缘 20pt。按钮与迷你播放栏之间留 20pt，播放栏隐藏时改为距底部安全区 20pt。列表末行可滚到按钮上方，两者之间留 12pt。本地歌单支持改名、删除、加歌和移除。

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
