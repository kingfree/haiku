# 设计：插件菜单动作、应用内 Toast 与插件定时任务

状态：设计稿（未实现） · 2026-11-30

## 0. 背景与调研结论

| 现状 | 位置 | 对设计的影响 |
|---|---|---|
| 账号 chip 菜单是 `ActionMenu`，静态两项「禁用/启用」「登出」（库插件多一项「编辑连接…」） | `src/shell/PluginSettings.tsx:319` | 在 `items` 前面拼接插件动作即可；`separatorBefore` 已支持分割线 |
| macOS 上 `ActionMenu` 弹出原生 NSMenu，菜单内无法显示 loading | `src/ui/Surfaces.tsx:83` | 执行中和执行结果只能在菜单外反馈，也就是 Toast |
| 描述符由「描述模式」求值 `definePlugin` 得到，函数会被序列化成 `"function"` | `descriptor.rs`、`haiku-jsrt/src/host.rs:494` | 新字段 `actions`/`tasks` 可以直接静态读取，安装时不执行插件代码 |
| `serde_json` 未开启 `preserve_order`，对象键会被排序 | `native/Cargo.toml` | 动作和任务**必须用数组声明**，否则菜单顺序会丢失 |
| SDK 的 `invoke` 按点路径在定义对象上找函数 | `sdk.rs` | 动作和任务按 `id` 查找，不能按数组下标查找（升级后下标会变） |
| 每个来源实例一个 VM，**调用串行执行**；超时从入队开始算；`TimeoutError` 会让 VM 退役，之后返回 `RebuildRequired` | `haiku-jsrt/src/lib.rs:308`、`source.rs:287` | 长任务会阻塞该来源的 `streams` 等调用；任务必须有宿主侧软超时（abort 先于硬超时），参考 `scraper.rs:154` |
| `Source::invoke` 已实现 `AuthExpired` 时单飞刷新并重放 | `source.rs:308` | 动作和任务走 `invoke`，自动获得凭据刷新 |
| 安装是一次性事务：暂存 → 描述 → 提交 | `host.rs:439 install_files` | 「安装前提示风险」需要拆成两阶段：先预检，确认后再提交 |
| 已有通知中心（`logs.notify` → `core.notifications`） | `haiku-store/src/logs.rs`、`Diagnostics.tsx:144` | 后台任务失败写入通知中心，窗口隐藏时也不会丢 |
| 已有后台调度先例：`sync.rs` 的 worker（`watch` 配置变更 + `sleep_until` + 指数退避） | `haiku-services/src/sync.rs:613` | 定时任务调度器沿用这一结构 |
| NSH 提供无样式的 `ToastManager` / `ToastStack` / `Toast`（Sonner 式动效、滑动关闭、读屏播报） | `.nsh/types/nsh/base.d.ts:5279,6374` | 不用自己写 toast 生命周期，只做样式和全局 store |
| **NSH 的 overlay 挂在最近的 modal 或根视图上**，后打开的在上层 | `nsh-core/src/core/overlay.rs:398` | 挂在 AppShell 根部的 toast 会被设置页（Sheet）和所有 Dialog **盖住**，需要「出口栈」方案（§2.3） |
| `ToastStack` 默认响应 Esc 关闭最新 toast | `base.d.ts:5308` | 会抢走 Esc 关闭弹窗的行为，必须设 `closeOnEscape={false}` |
| STANDARDS：即时可逆的设置用控件状态反馈，不弹成功提示 | `src/ui/STANDARDS.md` | 开关自动任务时不弹 toast；toast 只用于异步动作的结果 |

## 1. 总体结构

```
plugin.ts ─ actions[] / tasks[] ──► descriptor.json（静态：id、标题、确认、计划）
                                         │
         ┌───────────────────────────────┼──────────────────────────────┐
         ▼                               ▼                              ▼
 chip 菜单（TSX）              安装预检 + 风险弹窗（TSX）          自动化弹窗（TSX）
         │ runAction                    │ prepare/commit              │ setTaskEnabled / runTaskNow
         ▼                               ▼                              ▼
 PluginService（native/app） ────────────────────────────────── AutomationService（native/app）
         │                                                              │
         ▼                                                              ▼
 haiku-plugins::Source::invoke("action.run" / "task.run")   haiku-plugins::automation（调度器，无 NSH 依赖）
         │                                                              │
         └──────────────► 结果事件 ──► TSX toast store ◄──────────────────┘
                                  └──► 通知中心（后台失败）
```

所有权（与 ARCHITECTURE §3 一致）：任务开关、上次和下次运行时间、运行中状态、授权记录**归 Rust**；toast 队列、弹窗开关**归 TSX**。

## 2. 应用内 Toast 系统

### 2.1 API（`src/state/toasts.ts`，全局单例）

```ts
type ToastTone = "info" | "success" | "warning" | "error" | "loading";
interface ToastInput {
  id?: string;                 // 同 id 再次 show 时原地替换（loading → 结果）
  tone?: ToastTone;            // 默认 info
  title: string;
  description?: string;        // 最多 3 行
  action?: { label: string; onPress: () => void };   // 例如「重新登录…」「查看详情」
  timeout?: number | null;     // 默认 info/success 4s，warning/error 8s，loading 不自动消失
}
export const toast: {
  show(input: ToastInput): string;
  dismiss(id: string): void;
  /** 先显示 loading，再原地替换为成功或失败。 */
  promise<T>(work: Promise<T>, text: { loading: string; success: (v: T) => ToastInput | string;
    error: (e: unknown) => ToastInput | string }, id?: string): Promise<T>;
};
```

- 内部持有一个 NSH `ToastManager` 和一个 `revision` 信号；队列非空时用一个定时器（约 100ms）调用 `advance(paused)`，队列清空后停止计时。
- 最多同时可见 3 条（`visible(3)`），堆叠参数用 `ToastMotion.sonner()` 的默认值。
- 去重：同一来源、同一动作只保留一条（id = `action:<sourceId>:<actionId>`）。

### 2.2 视图（`src/ui/Toaster.tsx`）

- `ToastStack placement="bottomCenter" closeOnEscape={false}`，用 `Overlay` 放在底部居中。距窗口底边 `toast-offset-bottom` = 76pt（底栏 64pt + 12pt），不遮挡 PlayerDock；在设置页等没有底栏的表面里也保持同样位置，视觉一致。
- 单条 toast：宽 360pt，`popupSurface`（popover 底、border、`radius-surface` 14pt、`shadow-lg`），内边距 12pt；左侧 16pt 状态图标（success/warning/destructive 语义色，loading 用 Spinner），标题 13pt medium，说明 12pt muted；有 action 时右侧放 `Button size="sm" variant="secondary"`。
- **没有 hover 样式**。悬停时 ToastStack 展开并暂停计时，这属于功能性显隐，STANDARDS 允许；按钮本身仍不加 hover 样式。
- 向右滑动关闭（`swipeDirection="right"`）；`accessibilityLabel` = 标题 + 说明。减少动态效果由 NSH 处理。
- 新增 token：`toast-width`、`toast-offset-bottom`。颜色只使用现有语义 token。

### 2.3 出口栈：让 toast 显示在弹窗上方

问题：overlay 挂在最近的 modal 上。只在 AppShell 挂一个 `ToastStack` 的话，设置页（`Sheet`）和所有 `Dialog` 打开时，toast 会被盖住，而这次的入口恰好都在设置页里。

方案：`<ToastOutlet />` 可以在多处挂载。挂载时压入模块级栈，卸载时弹出，**只有栈顶的出口渲染 `ToastStack`**。

- 挂载点：`AppShell` 根部各一个；`Surfaces.Dialog` 和 `Surfaces.Overlay`（设置页 Sheet）内部各一个。所有弹窗都经过这两个封装（STANDARDS 规定），一次改动即可全覆盖。
- 弹窗关闭时，它的出口卸载，toast 回到下一层出口继续显示。NSH 的 Toast 被“移动”后不会再次播报。
- toast 的数据只存在 store 里，出口只负责渲染，切换出口不会丢失状态和计时。

### 2.4 使用规范（追加到 STANDARDS.md「状态与交互」）

- Toast 只用于**由用户触发、结果不在当前视图里体现**的异步操作（插件动作、立即运行任务），以及前台可见时的后台任务失败。
- 即时可逆的设置（例如任务开关）仍然只用控件状态反馈，不弹 toast。
- 表单或弹窗内的错误仍用就近的 `ErrorHint`，不用 toast 替代。
- 需要事后查看的信息（后台失败）同时写入通知中心；toast 可以错过，通知中心不会。

## 3. 插件菜单动作 `actions`

### 3.1 SDK

```ts
definePlugin({
  // ...
  actions: [
    {
      id: "checkin",                       // [a-z0-9-]，在插件内唯一
      title: "每日签到",                    // 菜单文字；需要进一步输入的动作以“…”结尾
      when: "signedIn",                    // "signedIn"（默认，有 auth 的插件）| "always"
      confirm: { title: "清除播放历史？", message: "云端历史将被删除", destructive: true }, // 可选
      timeout: 30,                         // 秒，默认 30，上限 60
      async run(ctx) {
        const r = await ctx.http.post("https://.../checkin").json<Api>();
        return { message: `签到成功，获得 ${r.points} 积分`, refresh: ["user"] };
      },
    },
  ],
});

type ActionResult = void | string | {
  message?: string;                        // 为空时显示「<title>完成」
  tone?: "success" | "info" | "warning";   // 默认 success
  detail?: string;                         // toast 第二行
  refresh?: ("user" | "home" | "me")[];    // 宿主随后刷新用户信息、首页缓存、我的歌单
};
```

- 失败时直接抛出 SDK 标准错误：`AuthExpired` 走现有的刷新加重放；`AuthRequired` 显示错误 toast，并附带「重新登录…」按钮；`RateLimited` 显示“请 N 秒后再试”；其他错误显示 `message`。
- `ctx` 与普通处理函数相同，另外增加 `ctx.trigger: "menu"`。
- 限制：最多 8 个动作；标题不超过 20 字；`id` 不能重复。校验在 `describe_package` 中完成，不合规即安装失败。

### 3.2 宿主实现

- **描述符**：`Descriptor` 增加 `actions: Vec<ActionInfo { id, title, when, confirm, timeout }>`（去掉 `run`）。`capabilities` 中保留 `actions.<id>`，供调试面板单独调用。
- **SDK 模块**（`sdk.rs`）：`invoke` 增加分支：`path === "action.run"` 时用 `definition.actions.find(a => a.id === args[0]).run` 调用。找不到时抛出 `Unsupported`。
- **调用**：`Source::invoke_with_timeout(path, args, extra, cancel, soft)`。在 `call_raw` 的硬超时（timeout + 5s）之前，先由宿主触发 `Cancellation`，让 JS 收到 `ctx.signal` 中止，避免 `TimeoutError` 让 VM 退役，做法与 `scraper.rs` 一致。
- **运行中状态**：`PluginService` 维护 `running: BTreeSet<(sourceId, actionId)>`，并写入 `list()` 快照中来源记录的 `runningActions` 字段。同一动作执行中时，菜单项置灰，避免重复点击。
- **导出**：`core.sources.runAction(sourceId, actionId) → Promise<{ tone, message, detail? }>`；结果为 `refresh` 时，由 Rust 完成对应刷新后再 resolve。

### 3.3 chip 菜单

```
┌──────────────────────┐
│ 每日签到             │  ← 插件声明的动作（按数组顺序；不满足 when 的不显示）
│ 领取会员时长         │
├──────────────────────┤
│ 自动化…              │  ← 仅当插件声明了 tasks
│ 编辑连接… / 重新登录…│  ← 现有项，保持原有条件
│ 禁用                 │
├──────────────────────┤
│ 登出                 │
└──────────────────────┘
```

- 来源已禁用或需要重新登录时，`when: "signedIn"` 的动作不显示，「自动化…」保持可用（可以查看和关闭任务）。
- 点击动作：若声明了 `confirm`，先弹出确认 Dialog（`destructive` 时确认按钮用 destructive 样式）；然后执行 `toast.promise(runAction(...), { loading: "正在<title>…", ... }, "action:<src>:<id>")`。
- 修改位置：`PluginSettings.tsx` 中 chip 的 `items` 构造抽成 `sessionMenuItems(pkg, source)`，便于做无界面测试。

## 4. 插件定时任务 `tasks`

### 4.1 SDK

```ts
tasks: [
  {
    id: "daily-checkin",
    title: "每日自动签到",
    description: "每天早上以你的账号签到一次，领取积分",   // 必填：风险弹窗和自动化弹窗中展示
    schedule: { daily: "08:30", jitter: 30 },          // 见下表
    requires: "signedIn",                               // 默认：有 auth 时为 signedIn
    notify: "auto",                                     // "auto"（默认：返回 message 才弹 toast，失败进通知中心）| "never"
    defaultEnabled: false,                              // 默认 false
    timeout: 30,                                        // 秒，默认 30，上限 60
    async run(ctx) {                                    // ctx.trigger: "schedule" | "manual"; ctx.lastRun?: number
      return "已签到";                                  // 返回值形状同 ActionResult
    },
  },
],
```

| `schedule` | 含义 | 宿主约束 |
|---|---|---|
| `{ every: "6h" }` 或 `{ every: 360 }`（分钟） | 固定间隔 | 最小 15 分钟 |
| `{ daily: "08:30", days?: [1,2,3,4,5] }` | 每天或指定星期几的本地时间 | `days` 取值 0–6，0 为周日 |
| `{ startup: true }` | 每次应用启动后运行一次：宿主在启动约 30 秒后、来源就绪且已登录时触发（`ctx.trigger: "startup"`）。可与 `every`/`daily` 并存：`{ daily: "08:30", startup: true }` | 同一次启动只运行一次；不参与 `catchUp` |
| 公共字段 `jitter?: number` | 在 [0, jitter] 分钟内随机延后，防止大量用户同一秒请求 | 上限 60 分钟 |
| 公共字段 `catchUp?: boolean` | 应用未运行而错过时，启动后补跑一次（默认 `true`） | 启动 60 秒后才补跑，且多次错过只补一次 |

v1 不支持 cron 表达式：常见需求（签到、刷新）只需要间隔和每日两种，而 cron 更难在 UI 中用自然语言展示。

### 4.2 调度器（`haiku-plugins/src/automation.rs`，不依赖 NSH）

- **状态文件**：`plugins/automation/<sourceId>.json`，由宿主私有，不在插件的 `storage` 中，因此插件无法自行开启任务：
  `{ tasks: { <taskId>: { enabled, lastRun?, lastStatus?, lastMessage?, nextRun?, failures } }, history: [...最近 20 条] }`。
- **授权记录**：`plugins/automation/consent/<pluginId>.json`：`{ version, tasks: [{ id, scheduleHash }] }`，安装确认时写入（§4.3）。
- **Worker**：结构与 `sync.rs::run` 一致。取所有启用任务中最早的 `nextRun`，用 `sleep_until(min(deadline, now+60s))` 等待；配置变更通过 `watch` 唤醒。
  - **使用墙钟**：每次唤醒都按 `SystemTime`/`chrono::Local` 重新计算，最长等待 60 秒，这样能正确处理系统睡眠唤醒、手动改时间和夏令时（tokio 的 `Instant` 在 macOS 睡眠期间会暂停）。
- **运行规则**：
  - 来源必须存在且启用、包已启用；`requires: "signedIn"` 时若 `needs_login` 为真，则记为跳过（skipped），并且只发一次「需要重新登录」通知。
  - 全局同时最多运行 2 个任务；同一来源串行执行。VM 本身就是串行的，同一来源内并行没有意义，还会阻塞播放相关调用。
  - 连续失败 3 次后**自动暂停**（enabled=false），并写入通知中心：“喜马拉雅·每日自动签到 已连续失败 3 次，已暂停”。用户重新开启时清零失败计数。
  - 应用退出时（`exit.rs`）取消运行中的任务并持久化状态；任务被中断时记为 `cancelled`，下次仍按计划运行。
- **事件**：`broadcast` 发出 `{ sourceId, taskId, status: started|succeeded|failed|skipped|paused, message }`，由 `native/app` 转发给 TSX。
- **生命周期**：登出、禁用来源或禁用包时，任务保留开关状态但不运行；删除来源时删除状态文件；删除包时删除授权记录。

### 4.3 安装前风险提示（两阶段安装）

`Host::install_files` 拆成两步：

```rust
pub async fn stage(&self, files) -> Result<Staged>;          // 解压、校验、describe，留在 .stage-xxx（崩溃后由 recover_installs 清理）
pub async fn commit(&self, staged: Staged) -> Result<Descriptor>;  // 现有的替换、激活、回滚逻辑
```

导出面：

```ts
core.plugins.prepareImport(location) → { token, descriptor, previous?: { version }, risks: Risk[] }
core.plugins.commitImport(token)     → snapshot
core.plugins.discardImport(token)
type Risk = { kind: "tasks"; added: TaskInfo[]; changed: TaskInfo[] };   // 以后可以扩展其他类型
```

- 风险由 Rust 计算：新安装且有 tasks，或升级时**新增任务、或任务计划变得更频繁**（与授权记录比较）时才返回 `risks`。纯版本升级且任务不变时不打扰用户。
- 没有风险时，TSX 直接 `commitImport`，与现在体验一致。
- 风险弹窗（`Dialog` w-104）：

```
┌ 安装「喜马拉雅」？ ────────────────────────── ✕ ┐
│ 该插件包含自动化任务。启用后，Haiku 会在后台   │
│ 以你登录的账号身份定期联网执行下列操作，无需你 │
│ 再次确认。请只安装你信任的插件。               │
│                                                │
│  每日自动签到          每天 08:30（±30 分钟）  │
│  每天早上以你的账号签到一次，领取积分          │
│                                                │
│ 任务默认关闭，可以随时在账号菜单「自动化…」中  │
│ 开启或关闭。                                   │
│                                [取消] [安装]   │
└────────────────────────────────────────────────┘
```

- 确认后写入授权记录。升级中新增的任务**一律默认关闭**，即使插件声明了 `defaultEnabled`。
- 开发者工作区热重载（`watchWorkspace`/`watchDirectory`）不弹窗，但其中的任务强制默认关闭，并在调试面板中标注。
- 内置插件不声明 tasks。

### 4.4 自动化弹窗（chip →「自动化…」）

```
┌ 自动化 · 喜马拉雅 · 听友289887807 ─────────── ✕ ┐
│ 每日自动签到                              [●  ] │
│ 每天 08:30（±30 分钟）                          │
│ 上次：今天 08:41 成功 · 已签到，获得 10 积分     │
│ 下次：明天 08:30 左右              [立即运行]   │
│ ─────────────────────────────────────────────── │
│ 刷新播放凭据                              [  ○] │
│ 每 6 小时                                       │
│ 已自动暂停：连续失败 3 次 ⚠                     │
│ ─────────────────────────────────────────────── │
│ 任务以你的账号身份在后台运行，仅在 Haiku 运行时  │
│ 执行。                                          │
└─────────────────────────────────────────────────┘
```

- 开关即时生效，通过控件状态反馈，不弹 toast。
- 「立即运行」使用 toast（`trigger: "manual"`），并计入历史，但不影响下次的计划时间。
- 计划文案由 Rust 生成（`describe_schedule`），保证安装弹窗、自动化弹窗、通知中心三处一致。
- 导出：`core.automation.tasks(sourceId)`、`setEnabled(sourceId, taskId, on)`、`runNow(sourceId, taskId)`、`onChange(cb)`。

### 4.5 后台结果的反馈

| 情况 | 反馈 |
|---|---|
| 定时任务成功且**返回了 message**（`notify` 不为 `never`） | 窗口可见时弹 success toast；不进入通知中心。这适用于“确实做了事”的情况，例如领取成功 |
| 定时任务成功但返回 `void`/`null` | 不提示，只记入历史。用于“已经做过，无需再做”，例如今天已领取 |
| 定时任务失败（`notify` 不为 `never`） | 写入通知中心；窗口可见时同时弹 error toast，附「查看」按钮打开自动化弹窗 |
| 自动暂停或需要重新登录 | 始终写入通知中心（不受 `notify` 影响） |
| 立即运行或菜单动作 | 只弹 toast |

## 5. 改动清单

| 层 | 文件 | 改动 |
|---|---|---|
| SDK | `sdk/haiku.d.ts`、`docs/PLUGIN_SDK.md`、`sdk/GUIDE.md` | `Action`、`Task`、`ActionResult`、`Schedule` 类型及文档 |
| 插件 crate | `descriptor.rs` | 解析并校验 actions/tasks，增加字段 |
| | `sdk.rs` | `action.run` / `task.run` 按 id 分派；`ctx.trigger`、`ctx.lastRun` |
| | `source.rs` | 可配置超时与软取消 |
| | `host.rs` | `stage`/`commit` 拆分；删除来源或包时清理 automation 状态 |
| | `automation.rs`（新） | 计划计算、调度 worker、状态持久化、事件 |
| | `contract.rs` | 契约测试：动作和任务能按 id 调用，返回值符合 `ActionResult` |
| app | `plugins.rs` | `runAction`、`prepareImport`/`commitImport`/`discardImport`、快照增加 `runningActions` |
| | `automation.rs`（新导出类）、`core.rs`、`exit.rs` | `core.automation`，退出时关闭 worker |
| TSX | `src/state/toasts.ts`、`src/ui/Toaster.tsx`（新） | store、出口栈、样式 |
| | `src/ui/Surfaces.tsx` | Dialog/Overlay 内挂 `ToastOutlet` |
| | `src/shell/AppShell.tsx` | 根出口；把自动化事件转成 toast |
| | `src/shell/PluginSettings.tsx` | 菜单拼装、确认弹窗、风险弹窗、自动化弹窗；三处导入入口改走两阶段安装 |
| | `src/shell/devtools/*` | 调试面板列出 actions/tasks，可以手动触发 |
| 主题 | `src/ui/theme/*` | `toast-width`、`toast-offset-bottom` |
| 规范 | `src/ui/STANDARDS.md` | §2.4 的 Toast 规范 |

## 6. 实施顺序（每步都能独立编译、通过检查）

1. **Toast 系统**：store、出口栈、样式和规范。可以先替换几处现有的 `state.error` 文本做验证。
2. **actions**：描述符、SDK 分派、软超时、`runAction`，以及 chip 菜单和确认弹窗。
3. **两阶段安装**：拆分 `install_files`，改造三处导入入口。暂时只有「无风险时直接提交」这条路径。
4. **tasks**：描述符、计划计算、调度器、`core.automation`、风险弹窗、自动化弹窗、通知中心接入。
5. **SDK 文档、契约测试与调试面板**。

## 7. 测试

- Rust 单元测试：`next_run` 覆盖间隔、每日、星期过滤、jitter 边界、夏令时、跨午夜和补跑；描述符校验覆盖重复 id、间隔过短、超时超限、非数组声明；调度器在 `tokio::time::pause` 下测试失败退避、自动暂停、来源禁用时跳过和退出时取消；`stage`/`commit` 测试崩溃恢复和中途丢弃。
- 插件 crate 集成测试：动作抛出 `AuthExpired` 时刷新并重放；长任务软超时后 VM 仍可用（随后调用 `streams` 成功）。
- TSX 无界面测试：`sessionMenuItems` 的组合（已禁用、需要登录、无动作、有任务）；弹窗打开时 toast 渲染在弹窗的出口中；Esc 关闭弹窗而不是 toast。
- 真实窗口截图：toast 在主窗口、设置页、Dialog 三种表面上的位置和层级，浅色与深色两种主题。

## 8. 已确认的决策（2026-11-30）

1. **任务默认状态**：默认关闭；插件声明 `defaultEnabled: true` 的任务在首次安装确认后开启。升级新增的任务一律关闭。
2. **Toast 位置**：底部居中，位于播放栏上方（`toast-offset-bottom`）。
3. **计划时间**：用户只能开关任务，计划完全由插件声明，不提供覆盖。
