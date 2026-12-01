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
- **Tab**：发现 · 搜索 · 音乐库 · 我的。
- **页面**：每个 `NavPage` 同时给 `title`（系统标题栏）；Android 返回键由 NavStack 处理，需要拦截时用 `BackHandler`。
- **迷你播放条**：固定在 TabBar 上方，点开全屏播放页（MB-02 起）。滚动内容底部预留其高度。
- **安全区**：顶部、底部用 `env(safe-area-inset-*)`，不写死数值。

### 3.1 悬浮玻璃导航栏（GlassTabBar）

外形：iOS 26 风格的胶囊，悬浮在内容之上，不占布局。

| 项 | 值（token） |
|---|---|
| 位置 | 左右距屏幕边 `mobile-tabbar-inset` 20pt；底部距安全区上沿 `mobile-tabbar-gap` 8pt |
| 尺寸 | 高 `mobile-tabbar-height` 64pt，圆角为高度一半（`rounded-full`） |
| 条目 | 等分宽度；图标 24pt 在上，标签 10pt medium 在下，间距 2pt；未选中 `foreground` 70%，选中 `primary` |
| 选中指示 | 胶囊内一块中性高光小胶囊（`mobile-glass-pill`，四周内缩 4pt，全圆角），覆盖的图文使用品牌色 |
| 内容避让 | 页面滚动内容底部留 `mobile-tabbar-clearance` = 高度 + 间距 + 16pt，另加底部安全区 |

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

### 3.2 发现页搜索与来源导航

搜索入口位于双列列表头部，高 36pt，上下各留 6pt。点击切到搜索 Tab，上滚时随列表离屏。下一行是 38pt 高的来源导航，当前来源用 16pt 粗体，其余用 14pt 次要文字。放不下的来源收进右侧玻璃菜单。列表头按导航行高度留位；来源行位移和整宽玻璃背板的透明度由原生滚动值驱动，滚过搜索区后固定在安全区顶部。搜索入口、来源与更多按钮通过 `hitSlop` 扩展触控范围。

## 4. 交互与视觉

- 触控优先：点击区域不小于 44pt；没有 hover；按下反馈用 `active:`（透明度或轻微缩放）。
- 同一套主题与品牌色；手机专用几何（行高、封面尺寸、边距）以 `mobile-*` token 加进 `src/ui/theme/haiku.json`，页面里不写魔法数。
- 列表一律虚拟化（`List` / Rust `TrackList`）；高频数据（进度、歌词）只在 Rust 组件内绑定，和桌面一致。
- 设计细则遵循 nsh-design-guides 中 Mobile 一节；与 `src/ui/STANDARDS.md` 冲突时，手机端以本文件为准（STANDARDS 是桌面标准）。

## 5. Rust 侧

- 用 cfg 区分平台：`#[cfg(any(target_os = "android", target_os = "ios"))]` 为手机。桌面专属模块（菜单栏、桌面歌词、全局快捷键、剪贴板 arboard、AI 歌词 ASR worker、macOS 原生组件）在手机上不编译。
- **导出面保持一致**：TS 类型由 Rust 生成，导出在不同平台上消失会让 TSX 类型分叉。桌面专属导出在手机上保留签名，返回 `CAPABILITY_UNSUPPORTED` 或什么都不做。
- **数据根**：手机没有 `HOME`，数据根取应用沙盒目录（由 NSH 提供的应用数据路径，经 `native/app` 传给 `haiku-store`），领域 crate 不依赖 NSH。
- **音频**：`rodio`/`cpal` 在 Android 走 oboe（需要 NDK 的 C++ 工具链与 cmake）；后台播放、音频焦点与系统媒体通知作为后续任务。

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
