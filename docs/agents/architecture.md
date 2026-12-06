# MPlayer 架构细节

低频参考：跨模块契约与单点。**文件清单不写在这里**——`docs/agents/module-map.md` 由 `node scripts/module-map.mjs` 从源码生成（导出 + 首段 JSDoc），`--check` 在 `static` 分片里拦漂移。

Electron 安全基线（`contextIsolation` / `nodeIntegration` / `sandbox` / `webSecurity` / preload 桥形状）由 `scripts/electron-security-gate.mjs` 断言，改这些值先改门禁。

## IPC

通道名 `domain:action`。渲染端请求/响应用 `invoke`，推送用 `on`。

**MusicApi 单通道**（ADR-0001）：`musicApi:call(method, ...args)`。契约 = `BASE_METHODS ∪ CONTENT_METHODS ∪ MainOnlyMethods`（`src/shared/musicApiContract.ts`）；内容方法自 `DirectSourceClient` 接口派生、带 `source` 首参，主进程按 `CONTENT_METHODS` 清单循环分派到 `getDirectClient(source)`，未知方法返回失败封套。加内容方法 = 直连客户端加方法 + 清单加字符串，其余自动（完整性测试兜底）。

**语义通道**（ADR-0002）：`cache:*`、`cover:getAccent`、`window:*`（自绘标题栏用）、`playbackTrace:list|clear|export`，以及 favorite / history / playlist / localMusic / settings / download / dialog / app / update 各自的 `domain:action` 组。

**悬浮歌词**（ADR `2026-11-19-desktop-lyric-overlay-window`）：`lyricOverlay:state` 主窗 → 主进程 → 覆盖层（`LyricOverlaySnapshot` 全量快照），`lyricOverlay:getState` 覆盖层加载先拉一次。state 只收主窗 webContents + dist/dev 可信来源，getState 只认覆盖层 webContents，覆盖层导航只放行自身页面 / dev 同源、`window.open` 一律 deny。

**Push（main→renderer）**：`download:progress|complete|error`、`localMusic:folderChanged`、`tray:action`、`shortcut:action`、`update:status`、`window:maximized`。**反向 `send`**：`tray:state`（当前歌/播放态）。

## 跨模块单点

这些是「必须处处记得接」的接线，评审的判据是「有没有第二个落点」：

- **队列状态转移**：`src/renderer/store/queueState.ts` 的 `planQueueState` 一次产出 `playlist` + `index` + `shuffle` 三元组；`ShufflePolicy` 显式表达意图（align / reseed / replace-id / locate / settle / reorder-shuffle / mode / clear）。落盘不在它内（纯函数）——playerStore 的订阅是落盘唯一出口。`queueStateSingleEntry` 用例钉住「唯一入口 + 落盘唯一出口」。
- **播放失败处置**：core `shared/skipGuard` 的 `decideAfterPlaybackFailure` 是唯一决策点（同曲 fresh 重试一次 → 终局失败后按「离线 / 关跳歌 / 队列空 / 连续失败 3 首」→ 停，否则跳）；计数只在真正开始播放时归零，离线 predicate 与偏好由宿主注入，文案 core 单一来源。
- **歌单写入**：桌面 `playlistWriteAdapter`、移动端 `createMobilePlaylistWriter`，两者只把「读目标快照」与「同名冲突怎么办」两个回调交给 core `writeSongsToPlaylist`；「同一首歌」判据唯一实现在 core `utils/songDedupe.classifySong`。
- **可播 URL 编码归一**：只在解析链唯一出口 `shared/sourceRouter.resolveRoutedInner`（四条腿 + 预取命中一处覆盖）；实现 `utils/urlEncoding` 不进 barrel，守卫 `src/__tests__/downloadUrlEncodingSingleSource.test.ts`。
- **时长取证降级链**：core `shared/playbackGuard.pickDurationEvidence`（L1 源自带 → L2 音频头 → L3 体积÷码率 → L4 仅文本 → L5 仅 source 声明，±2s），tier3 护栏与直连腿共用。
- **来源展示名**：`shared/sourceRouter.SOURCE_DISPLAY_NAMES`；移动端 `stores/sourceStore.SOURCE_LABELS` 直接引用同一对象。
- **时限常量**：`shared/playbackBudgets`（四层：单请求超时 / 墙 / 预算 / 传输重试）+ `shared/resolutionBudget`（解析链总预算，一次解析链创建一个、作为参数下传，不是模块级全局态）。

## 播放链路形状

官方直连优先 → tier3 订阅源兜底。`resolvePlayableSongRouted` 产出 `RoutedPlayable = { url, nonFull, via: 'direct'|'tier3', guard }`：tier3 只替换流 URL，绝不铸造新身份。tier3 执行器 `tier3/tier3Api`：每源候选过 `playbackGuard` 才采用；单源墙按 kind 分档（`url-resolver` 2s / `search-then-resolve` 2.5s，只计搜索 + 解析，候选嗅探独立 1s 不占该墙）；跨歌在飞 K=3 排队不计入 6s 预算；整链预算耗尽会中止在飞请求并停止遍历后续源。清单 schema 见 `docs/agents/tier3-manifest.md`。

## 渲染层要点

- 路由 `router/index.tsx` 是 HashRouter 全懒加载；`overlay/` 是独立多页入口 `lyric-overlay.html`（零取词零判源，收快照后用 core `parseLRC` / `findCurrentLyricIndex` 本地时钟换行，preload 只给 `getState` / `onState`）。
- `services/playbackClock` 是播放位置/时长读模型（点击/拖动/键盘 seek + seek 乐观值防回跳 + 叶子窄订阅，位置与时长不进 store）。歌词逐字填充与行级换行共用同一个读数：`getPositionNow()` 直读传输层并带 50ms 单调护栏，`subscribePlaying` 只播播放态。
- `components/LyricsDisplay` 的行内填充沿用行级渲染：有 `words` 轨道按词切单元，纯 LRC 把正文按字符线性均分；每帧只写当前单元的 `--fill` CSS 变量、不 setState。
- `ui/` 是自建原语（1.9.0 起无 antd）；虚拟滚动 `@tanstack/react-virtual` + `hooks/useVirtualRows` / `components/VirtualRow` 是共享能力，`SongList` / `GroupedSongList` / 队列页共用；`SongRow` 是唯一行实现。

## 移动端要点

expo-router Stack + Tabs；Android 播放引擎是自写 Kotlin Expo Module `modules/native-player/`（media3 持队列 + 原生推进 + 媒体会话），iOS 回落 expo-audio。原生只执行副作用，判定是纯模块（`WindowSettlement` / `EndOfTrackPolicy` / `AdvancePolicy` / `LyricTiming`），语义源仍是 core（`skipGuard` / `planEndOfTrack`）。

Metro 吃 `packages/core/dist`：改 core 必须 `npm run core:build`；**新增/改名导出**还要 `npx expo start --clear`，否则真机红屏 `undefined is not a function`。
