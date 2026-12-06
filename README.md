# Haiku

基于 [Native Shell (NSH)](https://github.com/longbridge/nsh) 构建的跨端多插件音乐播放器，支持 **macOS 桌面端** 与 **Android / iOS 移动端**（桌面与手机共用同一个应用与 Rust 核心）。前端界面使用 TypeScript / TSX，核心音频播放、曲库、存储与插件运行时均在同进程内由 Rust 实现。

## 界面预览

### 桌面端（macOS）

| 发现与推荐首页 | 歌单详情页 | 正在播放页 |
| :---: | :---: | :---: |
| ![发现与推荐首页](screenshots/home.png) | ![歌单详情页](screenshots/list.png) | ![正在播放页](screenshots/playing.png) |
| 多插件音源切换、命令面板（`⌘K`）与原生毛玻璃底栏 | 封面自动取色、字符纹理页头与一键播放 / 批量下载 | 封面动态取色双栏布局与逐字滚动歌词 |

### 移动端（Android / iOS）

| 探索首页（推荐 / 分类） | 正在播放 · 封面 | 正在播放 · 歌词 |
| :---: | :---: | :---: |
| <img src="screenshots/mobile-discover.png" width="240" alt="移动端探索首页" /> | <img src="screenshots/mobile-playing.png" width="240" alt="移动端正在播放封面页" /> | <img src="screenshots/mobile-lyrics.png" width="240" alt="移动端正在播放歌词页" /> |
| **资料库（歌单 / 听书 / 收藏）** | **全局搜索** | **我的与设置** |
| <img src="screenshots/mobile-library.png" width="240" alt="移动端资料库" /> | <img src="screenshots/mobile-search.png" width="240" alt="移动端全局搜索" /> | <img src="screenshots/mobile-me.png" width="240" alt="移动端我的与设置" /> |

## 核心特性

- **桌面与手机一体架构**：共用 `App.tsx`、业务状态层（`src/state/`）与 Rust 核心；移动端提供触控优先的悬浮胶囊导航栏、迷你播放条、封面边缘 OKLab 渐变取色翻页播放页与虚拟化列表。
- **音频播放与有声书**：基于 Symphonia 与 rodio（Android 使用 Oboe，iOS 使用 AudioUnit）的流式边下边解码引擎、有界内存与磁盘前缀缓存、无缝切歌、均衡器（EQ）、响度归一化、睡眠定时与有声书播放支持。
- **歌词体验**：支持 LRC / KRC / YRC / TTML 解析与多来源联网歌词匹配，提供双栏（桌面）与翻页（移动）逐字滚动歌词；桌面端额外支持悬浮歌词、菜单栏歌词及本地 AI 逐字歌词生成。
- **系统原生集成**：
  - **macOS**：原生玻璃材质播放底栏、封面 Material You 动态取色、系统媒体中心与媒体键、全局快捷键。
  - **Android / iOS**：原生后台连续播放与锁屏媒体控制（Android `MediaSession` 前台服务 / 音频焦点 / 拔耳机暂停；iOS `AVAudioSession` 与 `MPNowPlayingInfoCenter`）。
- **本地曲库与歌单**：本地音频扫描与标签读写、元数据刮削、基于 Loro CRDT 的歌单与喜欢管理、GitHub Gist 跨设备同步、离线下载与 `.haikubak` 备份/恢复。
- **TypeScript 插件体系（v2）**：内置基于 QuickJS 的隔离插件运行时（`haiku-jsrt`），支持直接加载 `.ts` 插件源码、声明式认证、游标分页、插件后台自动化任务与内置开发者调试面板。

## 内置插件

仓库默认内置以下两个自建曲库插件（位于 `plugins/`）：

- **`subsonic`**：支持 Subsonic / OpenSubsonic 协议音乐服务器（如 Navidrome、Gonic 等）。
- **`feiniu`**：支持飞牛音乐（fnOS）曲库连接。
  - **网络与中转说明**：填写 `http://` 或 `https://` 地址时为直连模式，仅与你配置的服务器通信；填写 **FN ID** 时，插件会通过飞牛官方 FN Connect 解析服务（`https://5ddd.com/api/v1/fn/con`）获取对应的 `<fnId>.5ddd.com` 中继地址并经该服务转发请求。

## 安装与使用（macOS）

要求 **macOS 14+**。从 Release 页面按本机芯片架构下载对应 `.zip` 压缩包：

- **Apple Silicon（M 系列芯片）**：`Haiku-<version>-macos-arm64.zip`
- **Intel 芯片（AMD64 / x86_64）**：`Haiku-<version>-macos-x86_64.zip`

解压后将 `Haiku.app` 拖入「应用程序（`/Applications`）」目录。

> **首次打开提示「已损坏，无法打开」或「无法验证开发者」？**
>
> 本项目暂未使用 Apple 开发者证书签名与公证，直接打开可能会被 macOS Gatekeeper 拦截。请在终端执行以下命令清除隔离属性后再启动：
>
> ```sh
> xattr -cr /Applications/Haiku.app
> ```

## 开发环境要求

- macOS 14+
- [Rust 工具链](https://rustup.rs/)（支持 Rust 2024 edition）
- [NSH CLI](https://github.com/longbridge/nsh)（0.8.1）

### Android arm64 模拟器与打包（macOS）

安装 Android SDK、NDK、SDK CMake 和 JDK，并启动 arm64 模拟器。NSH 设置 C 编译器、链接器和 bindgen 的 sysroot，音频后端还需要 NDK 的 C++ 编译器。

```sh
rustup target add aarch64-linux-android
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/28.2.13676358"
export CXX_aarch64_linux_android="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/darwin-x86_64/bin/aarch64-linux-android26-clang++"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmake/3.22.1/bin:$PATH"
nsh run --target android
```

配置好上述工具链后，运行 `python3 scripts/package-android-arm64.py` 可生成启用完整 LTO 和原生库压缩的 arm64 APK，产物在 `.nsh/out/release/`。默认使用本机 Android 调试签名。正式签名可传入 `--keystore` 和 `--key-alias`，并通过 `NSH_KEYSTORE_PASSWORD` 提供密码。

## 快速开始

在仓库根目录执行：

```sh
# 检查项目配置与类型
nsh check

# 构建应用
nsh build

# 运行 macOS 桌面应用
nsh run App.tsx --target macos

# 在 macOS 窗口中直接预览移动端界面（390×844）
nsh run MobilePreview.tsx --target macos --window-size 390x844

# 运行 Android / iOS 移动端
nsh run --target android
nsh run --target ios

# 打包 macOS .app
nsh package --target macos
```

单独检查 Rust 工作区：

```sh
cargo check --manifest-path native/Cargo.toml --workspace
```

## 项目结构

```text
.
├── App.tsx                # 应用主入口（按平台分流桌面 / 移动端）
├── MobilePreview.tsx      # macOS 窗口预览移动端界面入口
├── nsh.json               # NSH 应用配置
├── src/
│   ├── shell/ & pages/    # 桌面端 Shell 与页面
│   ├── mobile/            # 移动端 Shell、页面与触控组件
│   ├── state/             # 桌面与手机共享的业务状态与数据加载
│   └── ui/                # 共享主题 Token、图标与基础组件
├── android/               # Android 原生前台媒体服务与 haiku-media.jar
├── native/
│   ├── app/               # NSH 原生导出模块与高频 Rust UI 组件
│   ├── crates/            # 领域 crate（asr / audio / playback / lyrics / store / jsrt / plugins / library / services / palette / macos / model）
│   └── tools/haiku-plugin # 插件脚手架与契约测试 CLI
├── plugins/               # 内置插件（subsonic、feiniu）
├── sdk/                   # 插件 SDK 类型定义、模板与编写指南
├── scripts/               # Android jar 构建与 arm64 APK 打包脚本
├── docs/                  # 架构、移动端设计与插件 SDK 文档
├── assets/                # 应用图标与 UI 资源
└── packaging/             # 发布打包配置
```

## 文档

- [架构说明](docs/ARCHITECTURE.md)
- [手机版架构与设计说明](docs/MOBILE.md)
- [移动端歌单说明](docs/MOBILE_PLAYLISTS.md)
- [插件范式 v2 与 SDK 规范](docs/PLUGIN_SDK.md)
- [插件动作与自动化](docs/PLUGIN_ACTIONS_AUTOMATION.md)
- [插件编写指南](sdk/GUIDE.md)

## License

Haiku is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE) for the full text.

内置第三方资源保留其各自许可证，详见 `assets/**/LICENSE*`、`assets/player/desktop-disc.NOTICE.txt` 与 `native/app/assets/THIRD_PARTY_NOTICES.txt`。
