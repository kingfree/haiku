# 架构

## 1. 总览

```
┌──────────────────────────── 一个进程 ────────────────────────────┐
│ TSX 屏幕（QuickJS, NSH）                                         │
│   App.tsx · src/pages/* · src/ui/*（应用组件库）· 导航 · 页面状态   │
│        │ import { Core, TrackList, … } from "haiku/native"       │
│ ───────┼──────────────────────────────────────────────────────── │
│ native/app（NSH crate, #[native_module("haiku/native")]）        │
│   导出 class/module · Rust 组件（列表/进度/歌词/底栏）              │
│   CoreBridge：核心事件 → 引擎线程 → signal / Callback.post        │
│        │ 普通 Rust 调用                                          │
│ ───────┼──────────────────────────────────────────────────────── │
│ 领域 crate（不依赖 NSH）                                          │
│   haiku-playback · haiku-plugins · haiku-library · haiku-store   │
│   haiku-audio · haiku-lyrics · haiku-services · haiku-model      │
│        │                                                         │
│   haiku-jsrt（quickjs-jit，每来源实例一个 runtime）  symphonia  Loro │
│ ───────────────────────────────────────────────────────────────  │
│ haiku-macos：MPNowPlaying · NSStatusItem · 桌面歌词 · 热键 · NSView │
└──────────────────────────────────────────────────────────────────┘
```

Haiku 采用**单进程混合架构**，TSX 屏幕与 Rust 核心运行在同一进程中，层与层之间只通过 Rust 函数调用与 NSH 导出边界通信。

## 2. 仓库结构

```
haiku-nsh/
  nsh.json                 # "rust": "native/app"，无 "root"，入口 App.tsx
  App.tsx                  # 挂载、主窗口、Core 注入
  src/
    pages/                 # 每个功能一个目录：discover/ search/ library/ …
    ui/                    # 应用自有样式组件库（包装 nsh/base），主题 token
    shell/                 # 侧栏、顶栏、导航栈、命令面板、窗口
    state/                 # 只放页面状态与 Rust 状态的镜像信号
  native/
    Cargo.toml             # workspace
    app/                   # NSH crate：导出面、Rust 组件、原生组件注册
    crates/
      haiku-model/         # 共享领域类型：EntityRef、Track、错误码、ID 编码
      haiku-audio/         # 解码/输出/预加载/EQ/响度/媒体缓存（来自 player.rs effects.rs loudness.rs media_cache.rs）
      haiku-lyrics/        # LRC/KRC/YRC/TTML 解析与歌词来源链（来自 lyrics.rs）
      haiku-store/         # 数据根、原子落盘、设置、Loro 歌单（playlist_core.rs）、历史、统计、日志、凭据
      haiku-jsrt/          # 插件 JS 运行时底层：基于 NSH 的 quickjs-jit + quickjs-jit-stdlib
      haiku-plugins/       # 音乐 SDK：`haiku` 模块、包仓库、来源实例、SourceApi（依赖 haiku-jsrt）
      haiku-library/       # 本地扫描、标签读写（local_scan.rs）、刮削编排
      haiku-playback/      # 队列、播放编排、会话恢复、睡眠定时、电台续歌
      haiku-services/      # 目录聚合（首页/搜索/分类）、下载（downloader.rs）、Gist 同步、备份
      haiku-palette/       # 封面 Material You 取色（cover-palette）
      haiku-macos/         # AppKit 集成（menubar.rs desktop_lyrics.rs *.m）
    tools/
      haiku-plugin/        # 插件 CLI：new / check / test（契约测试套件）
  sdk/
    haiku.d.ts             # 插件 SDK 类型（随宿主版本发布）
    templates/             # provider / library / scraper 模板
    GUIDE.md               # 插件编写指南
  plugins/                 # 内置插件（v2 源码，.ts）
  docs/                    # 架构与插件开发文档
```

关键模块归属：
- `haiku-model::events::EventSink`：所有核心事件的统一出口，保留 generation。
- `haiku-library::tags`：音频标签读写（`AudioTags`、`write_tag`），本地曲库与下载共用；`haiku-services` 依赖 `haiku-library`。
- `haiku-store::data_root`：数据根解析。
- 桌面歌词：macOS 为 `haiku-macos::desktop_lyrics` 的 AppKit 面板；其他桌面平台为 `app/src/platform/desktop_lyrics_window.rs` 的 NSH overlay 窗口（需 `nsh.json` 的 `capabilities.windows.overlay`），两者共用 `app/src/desktop_lyrics.rs` 的投影与 `layout`/`halo` 策略。GTK 4 无置顶、任务栏与位置 API，Linux 由 `platform/gtk_overlay.rs` 经 EWMH 补齐置顶并记住位置（`haiku_state/desktop-lyrics-window.json`），锁定时用输入区域只保留解锁按钮；GNOME Wayland 不允许客户端置顶，故 Wayland 会话下应用默认经 XWayland 运行（`HAIKU_WAYLAND=1` 或显式 `GDK_BACKEND` 可关闭）。

依赖规则：

- 领域 crate 之间单向依赖：`model ← audio/lyrics/store ← plugins/library ← playback/services ← app`。
- 领域 crate 不依赖 `nsh-*`，`cargo test` 可以脱离引擎运行（Coding Guides 中“业务逻辑放在不认识 NSH 的普通 Rust 类型里”）。
- `haiku-macos` 只被 `app` 依赖，并整体放在 `#[cfg(target_os = "macos")]` 下；其他平台使用同名 no-op 实现。

## 3. Rust / TSX 边界

原则（mixed.md）：每份状态只有一个所有者。**业务状态全部归 Rust**，TSX 持有镜像信号并通过方法请求修改；**屏幕状态归 TSX**。

| Rust 持有 | TSX 持有 |
|---|---|
| 队列、当前曲、播放状态、进度、音量、模式、睡眠定时 | 当前页面、导航栈、侧栏折叠 |
| 来源实例、登录状态、插件包 | 打开的弹窗、表单草稿、筛选与排序条件 |
| 曲库、歌单、喜欢、历史、统计、下载、缓存 | 选中的 tab、多选集合（提交时传给 Rust） |
| 设置（读写、校验、落盘） | 设置页的搜索框 |
| 歌词解析与当前行计算 | 布局、文案、样式 |

### 3.1 导出面（`haiku/native`）

| 导出 | 类型 | 说明 |
|---|---|---|
| `Core` | class | 应用唯一核心句柄，`Core.open()` 异步初始化数据根与各服务；以属性方式提供下列子服务 |
| `core.player` | class | `play(tracks, index)`、`toggle()`、`seek(s)`、`next()`、队列操作；`onState(listener) → Stop`（低频状态）。进度不经过 TSX |
| `core.sources` | class | 来源列表、登录流程、`call` 风格的类型化目录方法（home/search/detail…） |
| `core.library` `core.collections` `core.history` `core.stats` `core.downloads` `core.settings` `core.sync` `core.backup` `core.logs` | class | 各领域服务。读方法返回快照；`on*` 监听返回 `Stop` |
| `TrackList` | 组件 | 虚拟化歌曲列表，行内容由 Rust 绘制；通过 `Renderer` 让 TSX 定制少数插槽；事件：play、contextMenu、selectionChange |
| `SeekBar` `PlayerDock` | 组件 | 直接订阅 Rust 播放时钟的 signal，TSX 不接触进度 |
| `LyricsView` `KaraokeLine` | 组件 | 歌词滚动与逐字高亮，绑定 Rust 当前行与时钟 |
| `Artwork` | 组件 | 封面：经核心的图片缓存（携带 headers）落盘后显示本地文件，封面切换时淡入 |
| `NowPlayingBackdrop` | 组件 | 封面配色背景与渐变遮罩 |

规则：

- 高频数据（进度、缓冲、逐字时间轴）**只在 Rust 组件内部绑定**，不越过边界，也就不会触发 TSX 重新执行。
- TSX 侧对 Rust 状态的镜像集中在 `src/state/`，每份一个信号，只由监听器写入（避免 mixed.md 所说的“两侧写入”）。
- 导出即公共 API：每个导出写文档注释，`nsh build` 不允许出现 undocumented 警告。
- 页面切换、hot update 不会丢失播放状态，因为状态在 Rust。

### 3.2 为什么高频视图在 Rust

NSH 的细粒度响应式绑定模型可以只更新读取了变化信号的视图节点，因此播放进度、虚拟列表和歌词渲染等高频视图直接写在 Rust 组件内，避免数据高频穿越 JS/Rust 边界。在 macOS 上，逐字歌词与底部玻璃控制栏还可通过 `haiku-macos` 的原生组件进一步提升渲染体验。

## 4. 线程与事件模型

| 线程 | 运行内容 |
|---|---|
| NSH 引擎线程 | signal、组件、TSX、导出方法的同步部分 |
| tokio 运行时（`background`/`blocking`） | 插件调用、网络、扫描、下载、Loro 落盘 |
| 音频线程（cpal 回调、解码线程） | `haiku-audio` 音频流式解码与输出 |
| 每个插件实例的 JS 线程 | `haiku-jsrt` 独立 runtime |
| macOS 主线程 | AppKit 调用（菜单栏、浮窗、媒体中心），通过主队列派发 |

核心服务是 `Send + Sync` 的普通 Rust 对象，通过 `tokio::sync::broadcast`/`watch` 发布领域事件。`native/app` 的 `CoreBridge` 在引擎线程 `spawn` 一个泵任务，把事件写入 signal（Rust 组件读取）或用 `Callback::post` 通知 TSX。规则：

- signal 不是 `Send`，禁止被核心线程捕获（编译器会检查）。
- 播放时钟：音频线程把位置写入原子量；`CoreBridge` 以显示帧率读取它并写入 `position` signal，只在播放中且窗口可见时运行，暂停或隐藏时停止。
- 所有异步结果带 generation，过期结果在写入 signal 前丢弃，防止过期异步结果覆盖当前曲目。

## 5. 错误模型

- `haiku-model::Error { code: ErrorCode, message, source_id?, retriable, detail? }`；覆盖业务错误码（AUTH_REQUIRED、VIP_REQUIRED、GEO_RESTRICTED、NOT_FOUND、RATE_LIMITED、UPSTREAM_ERROR、PARSE_ERROR、PLAYBACK_EXPIRED、TIMEOUT、CANCELLED、PLUGIN_UNAVAILABLE、CAPABILITY_UNSUPPORTED、PLUGIN_ERROR）及本地错误码（IO、CORRUPT_DATA、UNSUPPORTED_FORMAT…）。
- 导出方法返回 `Result`，TSX 中表现为 Promise reject，并带 `code` 字段；页面按 code 决定展示重试、登录或详情。
- 日志统一写入 `haiku-store::logs`（app/plugin 两个频道），敏感凭据与参数自动脱敏。
