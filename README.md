# Haiku

基于 [Native Shell (NSH)](https://github.com/longbridge/nsh) 构建的 macOS 多插件桌面音乐播放器。前端界面使用 TypeScript / TSX，核心音频播放、曲库、存储与插件运行时均在同进程内由 Rust 实现。

## 界面预览

### 发现与推荐首页

整合多插件音源切换、全局搜索 / 命令面板（`⌘K`）、聚合歌单与插件歌单侧边栏，以及底部 macOS 原生毛玻璃播放控制栏。

![发现与推荐首页](screenshots/home.png)

### 歌单详情页

支持按专辑封面自动取色并搭配顶部字符纹理装饰，提供一键播放全部、批量下载及原生曲目列表展示。

![歌单详情页](screenshots/list.png)

### 正在播放页

基于封面 Material You 动态取色的双栏沉浸式播放界面，左侧展示专辑封面与播放控制，右侧同步呈现逐字滚动歌词。

![正在播放页](screenshots/playing.png)

## 核心特性

- **音频播放与音效**：基于 Symphonia 与 rodio 的流式边下边解码引擎、有界内存与磁盘前缀缓存、无缝切歌、均衡器（EQ）、响度归一化与睡眠定时。
- **歌词体验**：支持 LRC / KRC / YRC / TTML 解析，提供双栏正在播放页逐字歌词、macOS 桌面悬浮歌词、菜单栏歌词及多来源联网歌词匹配。
- **macOS 原生集成**：原生玻璃材质播放底栏、封面 Material You 动态取色背景、系统媒体中心与媒体键、全局快捷键。
- **本地曲库与歌单**：本地音频扫描与标签读写、元数据刮削、基于 Loro CRDT 的歌单与喜欢管理、GitHub Gist 跨设备同步、离线下载与 `.haikubak` 备份/恢复。
- **TypeScript 插件体系（v2）**：内置基于 QuickJS 的隔离插件运行时（`haiku-jsrt`），支持直接加载 `.ts` 插件源码、声明式认证、游标分页与内置开发者调试面板。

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

### Android arm64 模拟器（macOS）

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
├── App.tsx                # 应用主入口
├── nsh.json               # NSH 应用配置
├── src/                   # TSX 页面、Shell 与 UI 组件库
├── native/
│   ├── app/               # NSH 原生导出模块与高频 Rust UI 组件
│   ├── crates/            # 领域 crate（audio / playback / lyrics / store / jsrt / plugins / library / services / palette / macos / model）
│   └── tools/haiku-plugin # 插件脚手架与契约测试 CLI
├── plugins/               # 内置插件（subsonic、feiniu）
├── sdk/                   # 插件 SDK 类型定义、模板与编写指南
├── docs/                  # 架构与插件 SDK 文档
├── assets/                # 应用图标与 UI 资源
└── packaging/             # 发布打包配置
```

## 文档

- [架构说明](docs/ARCHITECTURE.md)
- [插件范式 v2 与 SDK 规范](docs/PLUGIN_SDK.md)
- [插件编写指南](sdk/GUIDE.md)

## License

Haiku is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE) for the full text.

内置第三方资源保留其各自许可证，详见 `assets/**/LICENSE*`、`assets/player/desktop-disc.NOTICE.txt` 与 `native/app/assets/THIRD_PARTY_NOTICES.txt`。
