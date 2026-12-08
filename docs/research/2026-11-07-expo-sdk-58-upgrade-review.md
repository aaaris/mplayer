# MPlayer Expo SDK 58 升级评估：收益、硬依赖与停线条件

> 评估日期：2026-11-07 · 类型：调研 · 审查基线：`cf7a5c4`（**2026-11-07 的历史快照，不是当前 master**；本文所有仓库读数只对该快照成立）· 关联：#667（audit 残余总账）、#738（安全收敛）、#737（Dependabot 告警）、#755 / PR #758（本文建议的落地）
>
> **状态（2026-12-08 归档时复核）：本文的建议已全部落地，按存档读，不要按待办读。** SDK 58 迁移由 #755 / PR #758 于 2026-11-17~18 完成（`2c0c933` / `c43504c` / `337a595`）：RN `0.88.1`、React `19.3.0`、Metro override `0.87.1`、media3 `1.9.1`、Gradle `9.4.1`、`Tabs` 走 `unstable_settings.anchor` + `backBehavior="initialRoute"`；`expo` 补丁级期望值会随上游漂移，看 `package.json` 与 #781。
>
> 因此 §1.1「当前基线」表、§3 风险清单、§4 红线 8/9、§5 推荐迁移顺序**均不代表当前 master**；§1.3 / §2.1 的 audit 读数同理不冻结（写时 3 high → 落地当时 0 → 2026-12-07 复核又为 18 条），现值一律看 #667 的最新复核评论。落地后的现状以 ADR `2026-09-29-dependency-update-governance.md` 的「2026-11-17 复核」节为准。
>
> 保留本文只为存证：§1.2 的官方矩阵与模板差异、§3.1 Metro override 的静默降级机制、§3.4 「CNG 反向不能跑 `expo prebuild`」这几条推理过程今天仍成立。
>
> 前置文档：`docs/research/2026-10-26-audit-residual-lifting-conditions.md`、`docs/adr/2026-09-29-dependency-update-governance.md`、`docs/adr/2026-09-29-native-playback-ownership.md`、`docs/adr/2026-09-29-ci-verification-boundary.md`。
>
> 结论口径：只回答「是否值得升、必须同步改什么、哪些红线先停」。本轮不改依赖、不实现升级。

## 0. 结论先行

**值得升，但要按「原生迁移」而不是「依赖 bump」做。** 建议在当前发版窗口之后单独开 `[Tooling]` / `[Chore]` 票和 PR，不把它混进安全补丁或 Dependabot 批次。

- **主收益是安全**：SDK 58 的 `expo-router@58` 不再依赖 `query-string`，当前 3 条 high（`decode-uri-component` / `query-string` / `expo-router`）和 2 条 Dependabot 告警可以干净归零，不需要会崩的 override。
- **主成本是原生**：`react-native 0.86.3 → 0.88.1`、AGP 9.2.1、Gradle 9.4.1、Kotlin 2.2.x（RN 0.88.1 版本目录是 2.2.0）、`compileSdk 37` / `targetSdk 36`、media3 1.9.1。PR CI 不编译原生，必须用 release dry-run + 真机播放链验收兜住。
- **不是「立即升」**：如果近期有 1.9.x 发版或没有 Android 真机窗口，先保持 SDK 57，显式接受 3 条 high；**不要**用 `decode-uri-component` override 作为替代（已在旧调研中实测会把路由 query 解析打成运行时异常）。

## 1. 现状与官方矩阵

### 1.1 当时的基线（`cf7a5c4`，2026-11-07）

下表为历史快照，现值看文首状态说明。

| 项 | 当时值 | 备注 |
| --- | --- | --- |
| `expo` | `~57.0.32` | 根与 `packages/mobile` 同一范围 |
| `expo-router` | `~57.0.30` | `main: expo-router/entry` |
| `react-native` | `0.86.3` | 根 `overrides.react-native` 也钉在 `0.86.3` |
| `react` / `react-dom` | `19.2.3` | 桌面与移动共用 |
| Metro 家族 | `^0.84.5` override | lock 实际解析到 `0.84.6` |
| Gradle wrapper | `9.3.1` | `packages/mobile/android/gradle/wrapper/gradle-wrapper.properties` |
| media3 | `1.9.0` | native-player 显式钉版，注释要求与 expo-audio 对齐 |
| `expo-audio` | `~57.0.5` | 使用 media3 1.9.0 |

### 1.2 SDK 58 官方期望（2026-11-07 读数）

Expo 官方版本表：SDK 58 = React Native **0.88**、React **19.3.0**、React Native Web **0.21.0**、最低 Node **22.13.x**。`api.expo.dev/v2/versions/latest` 给出的 SDK 58 期望值为 `expo ~58.0.23`、`react-native 0.88.1`、`react 19.3.0`、`metro ^0.84.6`；但实际安装的 `@expo/metro@58.0.0` 依赖 **Metro 0.87.1**（见 §3.1 的红线）。

SDK 58 模板（`expo-template-bare-minimum@sdk-58`）与 SDK 57 相比，Android 目录只差 5 个文件：

| 文件 | SDK 58 变化 |
| --- | --- |
| `android/gradle/wrapper/gradle-wrapper.properties` | Gradle `9.3.1 → 9.4.1` |
| `android/gradle.properties` | 新增 `android.builtInKotlin=false`、`android.newDsl=false`、`android.enableMinifyInReleaseBuilds=true` |
| `android/build.gradle` | Kotlin Gradle Plugin 支持 `android.kotlinVersion` 显式钉版 |
| `android/app/build.gradle` | `proguard-android.txt → proguard-android-optimize.txt` |
| `android/gitignore` | 新增 `gradle/gradle-daemon-jvm.properties` |

`expo-modules-autolinking@58` 的根工程默认值：`minSdk 24`、`compileSdk 37`、`targetSdk 36`、`buildTools 37.0.0`、NDK `27.1.12297006`、Kotlin 版本从 React Native 版本目录读取（RN 0.88.1 的 `libs.versions.toml` 为 Kotlin 2.2.0；Expo autolinking 插件自身构建用 2.2.21）。

### 1.3 当时的安全读数（2026-11-07）

基线 `cf7a5c4` 的 `npm audit --package-lock-only`：**3 high / 0 moderate / 0 low / 0 critical**，三条全部是同一棵 `expo-router@57 → query-string@7 → decode-uri-component@0.2.2` 链的投影：

```
decode-uri-component  high
expo-router           high  via query-string
query-string          high  via decode-uri-component
```

GitHub Dependabot 当前 open 2 条：

| 告警 | GHSA | 级别 | 包 | 影响区间 | 修复版 |
| --- | --- | --- | --- | --- | --- |
| #97 | `GHSA-qr28-fpjm-wq7f` | high | `decode-uri-component` | `<= 0.5.0` | `0.5.1` |
| #28 | `GHSA-vcc3-ghjq-m6fr` | medium | `decode-uri-component` | `<= 0.4.2` | `0.5.0` |

旧调研已实测：`query-string@7.1.3` 是 CJS，直接 `require('decode-uri-component')` 后当函数调用；`decode-uri-component@0.5.1` 是 ESM-only，override 后 `require()` 拿到的是命名空间对象，运行时报 `TypeError: decodeComponent is not a function`。所以这条链的**唯一干净解法是换掉父级 `query-string@7`**，而不是继续顶版。

## 2. 好处：哪些是本仓真实收益

### 2.1 安全：3 条 high + 2 条 Dependabot 告警归零

`expo-router@58.0.30` 的依赖表里已经没有 `query-string`；在 `expo@58.0.23 + expo-router@58.0.30 + react-native@0.88.1` 的最小树里，lock 中 `query-string` 与 `decode-uri-component` 均为 **ABSENT**，`npm audit --package-lock-only` 为 **0 high / 5 moderate**（剩余是 `glob` / `minimatch` 链，仓内 #738 的 override 已覆盖，需在完整树上复跑确认）。

这是本仓升级 SDK 58 的**首要、可量化理由**。`#667` 的验收标准是 audit 清零；SDK 58 是这条链唯一不回退到不安全 override 的路径。

### 2.2 支持窗口：SDK 58 是当前线

Expo 官方升级指南的原文口径：新 SDK 发布后，最新版本进入 current release status；**Expo Go 只支持最新 SDK**，旧版本在 Expo Services 上的向后兼容「much longer, but not forever」。SDK 58 于 2026-10-15 发布；当前 `expo@58.0.23` / `expo-router@58.0.30` 已积累约三周补丁。继续停在 57 是短期可行、长期必然要做的过渡，不是终态。

### 2.3 构建与原生：precompiled expo-modules-core + media3 1.9.1

- Expo 官方 changelog：SDK 58 的 `expo-modules-core` 提供 Android 预编译 `.so`；空白 SDK 58 工程的全 ABI clean debug build 从约 80 秒降到约 39 秒（M3 Pro）。本仓原生只在发版期构建，收益主要体现在 `release.yml` 的 `build-mobile`。
- `expo-audio@58.0.11` 使用 media3 **1.9.1**（当前 native-player 钉 1.9.0）。media3 1.9.1 是 patch release，Session 部分明确修复了「缺少 `COMMAND_SEEK_NEXT` / `COMMAND_SEEK_BACK` 时系统媒体通知出现空洞」的问题；本仓 `PlayerService` 正好用 `SessionPlayer` 覆写这四个 seek 命令，这条修复是正向收益。1.9.1 的 breaking 变更落在 HLS 的 unstable API 与自定义 `SegmentDownloader` 的 protected `execute` 方法；本仓两者都未使用。

### 2.4 Router：迁移面比想象小

本仓只使用 `Slot`、`Stack`、`Tabs`、`usePathname`、`useLocalSearchParams`、`useFocusEffect`、`router`、`Href`，没有 `expo-router/react-navigation` 深导入、没有自定义 navigator、没有 `useNavigation`、`navigationKey`、`beforeRemove`、`initialParams`、`redirect`。用 `expo-router@58.0.30` 的类型做编译探针，**唯一报错是 `<Tabs initialRouteName>` 已被移除**；`useFocusEffect`、全局 `router`、`FlatList` ref、`ComponentRef<typeof ScrollView>` 都仍能编译。

### 2.5 未来选项：expo-audio 58 的原生 playlist

`expo-audio@58` 新增了 `AudioPlaylist`（原生 media3 playlist）与 lock screen controls with playlists。它**不是本轮升级的理由**，但可作为升级后独立 spike：如果它能承载「原生持队列 + 原生推进」且不牺牲 core `skipGuard` / 预取窗口语义，未来可能减少 native-player 的维护面。当前不建议在 SDK 58 迁移里改播放架构。

## 3. 风险与必须同步的动作

### 3.1 P0：Metro override 会静默把 RN 0.88 拖回 Metro 0.84

这是本次评估发现的**最危险的一条**，因为 `expo install --check` 抓不到：

- `@expo/metro@58.0.0` 的依赖是 **Metro 0.87.1**（不是 `relatedPackages` 里写的 `^0.84.6`）。
- `react-native@0.88.1` 的 `@react-native/community-cli-plugin@0.88.1` 也要求 `metro ^0.87.1`。
- 根 `overrides.metro` / `metro-config` / `metro-transform-worker` 仍是 `^0.84.5`。用当前 overrides + SDK 58 依赖做 `npm install --package-lock-only`，lock 会解析成 **Metro 0.84.6**，且 npm 不报错。
- `expo install --check` 只看直接依赖；在最小 SDK 58 树里 Metro 0.87.1 也返回 `Dependencies are up to date`。因此这条只能靠 `npm ls metro` 或 lock 版本检查兜住。

**动作**：把三个 Metro override 改为 `0.87.1`（或直接删掉，让 `@expo/metro` / RN 自己解析），并在 PR 里贴 `npm ls metro metro-config metro-transform-worker @expo/metro @react-native/community-cli-plugin` 的输出。**不要把 `relatedPackages.metro = ^0.84.6` 当安装目标**；以实际依赖边 `@expo/metro@58.0.0 → metro 0.87.1` 为准。

### 3.2 P0：根 `overrides.react-native` 必须同步到 0.88.1

根 `package.json` 的 `overrides.react-native: 0.86.3` 会压过 `packages/mobile/package.json` 的声明。只改 mobile 不改根，`expo install --check` 会报 `react-native@0.86.3 - expected 0.88.1`；如果 CI 的 expo 分片因「未改依赖文件」走 warning 分支，还可能放过。**必须与 mobile 的 RN 一起改**，或删掉这条 override。

### 3.3 P0：React 19.3 会造成 workspace 双 React

SDK 58 要求 React **19.3.0**；桌面端当前精确 pin `19.2.3`。npm workspaces 下，根的直接依赖会留在根 `node_modules`，mobile 的 19.3.0 会嵌套到 `packages/mobile/node_modules`。`lucide-react-native`、`zustand` 等被提升到根的库会按根 React 解析，而 app 代码按 mobile React 解析，存在 **invalid hook call** 风险。

**动作**：把根与 mobile 的 `react` / `react-dom` / `@types/react` / `@types/react-dom` 一起抬到 `19.3.0`（或证明 Metro 只解析到一份 React），并跑桌面 `typecheck` + 四套测试 + Electron 冒烟。不要只改 `packages/mobile/package.json`。

### 3.4 P0：Android 模板 5 个文件必须手工落地，不能跑 prebuild

本仓是「CNG 反向」：`packages/mobile/android/` 已提交，`native-player` 是手写 Kotlin 模块，Android 构建直接 `gradlew`，不走 `expo prebuild`。Expo 官方升级指南的「删除 android/ios 目录重新生成」**不适用于本仓**；照做会丢掉 native-player 接线，并让 expo-audio 的 `AudioControlsService` 重新进入 manifest，违反「一个 app 只有一个 MediaSessionService」的 I3。

必须按 §1.2 的 5 个文件手工应用：

1. Gradle wrapper `9.4.1`。
2. `android.builtInKotlin=false`、`android.newDsl=false`（AGP 9 的 opt-out；不写会走新 DSL / 内置 Kotlin，和 RN/Expo 当前插件形态冲突）。
3. `android/build.gradle` 的 Kotlin 插件支持 `android.kotlinVersion` 显式钉版。
4. `android/app/build.gradle` 改用 `proguard-android-optimize.txt`。
5. `android/gitignore` 增加 `gradle/gradle-daemon-jvm.properties`。

`expo-build-properties` 在 `app.json` 里的 `buildArchs` / `usesCleartextTraffic` / minify / shrink 配置**只在 prebuild 时生效**；本仓实际靠已提交的 `gradle.properties` 和 `app/build.gradle`。不要以为升了 `expo-build-properties` 就会自动改原生。

### 3.5 P1：native-player 的 media3 必须从 1.9.0 对齐到 1.9.1

`packages/mobile/modules/native-player/android/build.gradle` 当前写死 `media3Version = "1.9.0"`，注释要求与 expo-audio 的预编译 AAR 一致。SDK 58 的 `expo-audio@58.0.11` 用 **1.9.1**；Gradle 会取最高版本，实际编译会到 1.9.1，但声明与注释会误导下一个人。**动作**：改成 `1.9.1`，并保留「不要上 1.10.x」的约束；在 release dry-run 里确认 `PlayerService` / `SessionPlayer` / `MediaLibrarySession.Callback` 仍按 1.9.1 的 API 编译。

RN 0.88.1 仍保留 `com.facebook.react.jstasks.HeadlessJsTaskContext` 与 `HeadlessJsTaskConfig`，构造签名（`taskKey`, `data`, `timeout`, `isAllowedInForeground`, `retryPolicy`）未变；native-player 的 headless 补窗理论上不需要重写。**但必须编译 + 真机验证**，不能只看源码存在。

### 3.6 P1：Router 的 `initialRouteName` 已移除

`packages/mobile/app/(tabs)/_layout.tsx` 当前：

```tsx
<Tabs initialRouteName="recommend" ...>
```

SDK 58 的 `Tabs` 类型已不接受该 prop（编译探针已复现 `Property 'initialRouteName' does not exist`）。迁移指南给出的替代是 layout 导出的 `unstable_settings.anchor`：

```tsx
export const unstable_settings = { anchor: 'recommend' };
```

同时更新文件顶部「initialRouteName="recommend"」的注释。其余 Router API 不需要改：`useFocusEffect`、全局 `router`、`Slot`、`Stack`、`Tabs`、`useLocalSearchParams`、`Href` 在 58.0.30 仍导出；`Tabs.Screen` 仍接受 `href: null` 隐藏搜索页。

注意：`initialRouteName` 的语义从「导航器初始路由」变成「深链锚点」；迁移后要在真机上验证「冷启 / 深链进详情页 / 返回」的栈底行为，不要只以 typecheck 绿为准。

### 3.7 P1：R8 optimize preset + AGP 9 的 release 风险

本仓已经开启 `android.enableMinifyInReleaseBuilds=true` 与 `android.enableShrinkResourcesInReleaseBuilds=true`；SDK 58 模板把默认 proguard 从 `proguard-android.txt` 换成更激进的 `proguard-android-optimize.txt`。native-player 有 consumer keep 规则（`-keep class expo.modules.mplayerplayer.** { *; }`），app 也有 `-keep class expo.modules.** { *; }`，理论上覆盖反射入口；但 AGP 9 + Kotlin 2.2.x + R8 optimize 的组合只能靠**签名 release 包安装后跑播放链**证明，不能靠 `assembleRelease` 绿。

### 3.8 P1：compileSdk 37 / targetSdk 36 / 发版 runner

SDK 58 默认 `compileSdk 37`、`targetSdk 36`、`buildTools 37.0.0`、NDK `27.1.12297006`。本仓 `release.yml` 的 `build-mobile` 没有 `android-actions/setup-android`，依赖 `ubuntu-latest` 预装 SDK；如果 runner 没有 SDK 37，AGP 可能自动下载（取决于 license / SDK auto-download），也可能在 tag 期直接失败。**动作**：在升级 PR 里做一次与 `release.yml` 同配置的 `./gradlew assembleRelease bundleRelease --no-daemon` dry-run；若 runner 缺 SDK，显式加 setup-android 或预装步骤。

`targetSdk 36` 还带来 Android 16 的 edge-to-edge / 预测性返回行为。本仓已 `edgeToEdgeEnabled=true`、`enableOnBackInvokedCallback=false`，但悬浮 TopBar / 底部 chrome / 播放器 overlay 都依赖手动 safe-area，必须在真机上走一遍。

### 3.9 P1：锁文件必须在 Linux 侧重建

#735 已实测：Windows 直接重建整份 lock 会丢 `@rollup/*` / `@esbuild/*` 的 Linux 可选包。SDK 58 升级会同时动 `expo` / RN / Metro / React，必须按 ADR 口径在 Linux/WSL 从干净 `git archive` 重建 lock，再用 Windows 的 `npm ci --ignore-scripts` + `npm run verify -- all` 复核。不要在 Windows 上直接 `npm install` 重算整份 lock。

### 3.10 P2：其他已确认的低风险项

| 项 | 结论 | 依据 |
| --- | --- | --- |
| `expo-file-system` | **不需要改代码**：`File.write()` 在 58 变 async，但本仓 `downloadService` 已 `await tmp.write(out)` / `await lrcFile.write(content)`；`File.info()` 仍同步，`contentUri`、`md5`、`expo-file-system/legacy` 仍在 | `expo-file-system@58.0.13` 类型/导出表 |
| `expo-constants` | `AppOwnership` / `appOwnership` 仍在 | `expo-constants@58.0.15` 类型 |
| `expo-intent-launcher` | `startActivityAsync` 仍在 | `expo-intent-launcher@58.0.3` 类型 |
| `expo-notifications` | 默认前台 handler 会展示通知；本仓只申请权限 + 建 channel，没有 `scheduleNotificationAsync`，无行为变化 | `expo-notifications@58.1.8` |
| `expo-build-properties` | `buildArchs` / `usesCleartextTraffic` / minify / shrink 键仍在 | `expo-build-properties@58.0.12` schema |
| `expo-linking` | 58 停止 query 双重 decode；本仓用 `encodeURIComponent` 拼路由，风险低，但深链含 `%` / `+` / `@` 时要验 | SDK 58 changelog |
| Expo Router Web | 58 默认 server output / 异步路由；本仓没有 web 产物，若未来要导出 web，显式设 `web.output` | Router 58 迁移指南 |
| `expo-dev-client` | 旧 dev build 不能跨 SDK 复用，必须重建 | Expo 升级指南 |
| RN 0.88 Strict TypeScript API | 本仓无 `react-native/Libraries/*` 深导入；`FlatList` ref / `ComponentRef<ScrollView>` 探针通过；完整 mobile `tsc` 仍需跑 | RN 0.88 release notes + 本仓类型探针 |
| RN 0.88 API removals | `InteractionManager`、`Touchable` 根导出、`Modal animated`、RN `StatusBar` 的 `backgroundColor/translucent/networkActivityIndicatorVisible` 均未在移动端使用 | 本仓 `rg` 结果 |

## 4. 红线：先停，不要继续往下做

1. **不要在没改 Metro override 的情况下升 RN / Expo。** 当前 `^0.84.5` 会静默把 Metro 0.84.6 顶到 `@expo/metro@58` 和 RN 0.88.1 下面；`expo install --check` 抓不到。
2. **不要只改 `packages/mobile` 而保留根 `overrides.react-native: 0.86.3`。**
3. **不要在根保留 React 19.2.3、mobile 单独上 19.3.0。** 双 React 的 invalid hook call 是运行时问题，typecheck 未必抓得到。
4. **不要在 Android 上跑 `npx expo prebuild`。** 会重生成原生目录、丢 native-player 接线，并把 expo-audio 的 `AudioControlsService` 重新加进 manifest，违反 I3。
5. **不要把 `expo install --check` 绿当成全部。** 它只检查直接依赖；必须加 `npm ls metro` / lock 版本检查。
6. **不要以 `assembleRelease` 绿作为发版证据。** AGP 9 + Kotlin 2.2.x + R8 optimize + media3 1.9.1 必须装机跑播放链；至少覆盖后台续播、锁屏 next/prev、通知、曲末接歌、下载更新。
7. **不要在 Windows 上重建整份 lock。**
8. **不要用 `decode-uri-component` override 作为「先消警」的捷径。** 旧调研已实测会崩；要么升 SDK 58，要么显式接受这 3 条 high。
9. **不要在发版窗口里顺手做 SDK 58。** PR CI 不编译原生，失败会在 tag 期才暴露；先发版，再单独迁移。
10. **不要假设 `expo-build-properties` 的 app.json 配置会改已提交的 Android 目录。** 必须手工改 gradle / manifest。

## 5. 推荐迁移顺序

1. **开票**：`[Tooling]` 或 `[Chore]`，写明「SDK 58 原生迁移 + audit 归零」，关联 #667。不要直接改 master（非文档类）。
2. **先改原生骨架**：按 §3.4 的 5 个文件改 Android；native-player media3 改 1.9.1；Router 的 `initialRouteName` 改 `unstable_settings.anchor`。
3. **再改依赖**：根与 mobile 的 `expo` 同范围到 `~58.0.23`；`expo-router ~58.0.30`；RN `0.88.1`；React/ReactDOM/types `19.3.0`；其余 `expo-*` 按 `expo@58.0.23` 的 `bundledNativeModules.json`；`react-native-screens ~4.30.1`、safe-area `~5.11.1`、svg `15.16.0`、slider `5.2.1`、web `~0.21.4`。
4. **改 roots overrides**：`react-native: 0.88.1`；Metro 三件套 `0.87.1`；保留 `react-native-worklets: ^0.13.0`（0.13.1 是 patch，若被检查到再钉 0.13.0）；复核 `node-forge` / `glob` / `minimatch` 的越界 override 在 SDK 58 下仍成立。
5. **Linux 重建 lock** → Windows `npm ci --ignore-scripts` → `npx expo install --check` → `npm ls metro` → `npm run verify -- all`。
6. **JS/ Metro 冒烟**：`npx expo start --clear`（真实拉 bundle）、`npx expo export --platform android`（如当前流程需要）、mobile `tsc`；确认 Router 路由 / 深链 / query 解析。
7. **原生 dry-run**：`./gradlew :app:assembleDebug`，再 `./gradlew assembleRelease bundleRelease --no-daemon`；确认 `compileSdk 37` / `buildTools 37` 在 CI runner 可用。
8. **真机验收**：签名 release APK 安装（不要用 debug 替代），按 `runtime-verification` skill 记录：冷启、tab 切换、隐藏搜索页、深链进详情、返回栈、播放/暂停、后台续播、锁屏 next/prev、通知、曲末接歌、下载 / 校验 / 安装器、R8 后 native-player 不崩。
9. **PR 证据**：PR 正文放 Summary / Evidence / Merge Danger；真机截图和 logcat 放 PR 评论，不入库。CI 绿后等人工审核，不自行合并。
10. **收尾**：合并后重跑 `npm audit --package-lock-only` 与 Dependabot；确认 3 条 high 归零后处理 #667；更新 ADR / 本调研的复核时刻。

## 6. 验证清单（可直接复跑）

```bash
# 依赖与 SDK 一致性
npx expo install --check
npm ls metro metro-config metro-transform-worker @expo/metro @react-native/community-cli-plugin

# 完整验证
npm run verify -- all

# 锁文件与审计
npm ci --ignore-scripts
npm audit --json --package-lock-only

# 原生
cd packages/mobile/android
./gradlew :app:assembleDebug
./gradlew assembleRelease bundleRelease --no-daemon
```

Windows PowerShell 下原生两条用 `.\gradlew.bat`；其余命令在 PowerShell 也可直接跑。

真机验收至少覆盖：

- 冷启 → 推荐 tab → 发现 → 搜索 → 歌单 → 本地歌曲；
- 深链 `mplayer://...` 进入 `album/[id]`、`artist/[id]`、`discover-playlist/[id]`，返回栈正确；
- 播放一首 → 后台 → 曲末自动接下一首；
- 锁屏 / 通知栏 next / prev（包含原生窗口最后一项的补窗路径）；
- 下载 / `.apk.md5` 校验 / 系统安装器；
- release 包（R8）下 native-player 的 Service、事件、通知均正常。

## 7. 未验证 / 下一手必须补

1. **完整仓的 SDK 58 lock + audit 未在本次评估中重建**。最小树已证明 `query-string` / `decode-uri-component` 消失；完整树还要验证 `glob` / `minimatch` / `node-forge` 的 override 在 SDK 58 下仍成立。
2. **`react-native-screens` 4.30.1 + 自定义 Tabs / `tabBar={() => null}` 的真机行为未验**。这是 Router 迁移后最可能出 UI 回归的点。
3. **AGP 9 + Kotlin 2.2.x + R8 optimize 对 native-player 的实际编译/运行未验**。源码 API 仍在，但不能替代编译和真机。
4. **`compileSdk 37` / `buildTools 37` 在 `ubuntu-latest` 发版 runner 的可用性未验**。需要一次 release dry-run。
5. **`expo-linking` 58 的 query 双重 decode 变更对本仓深链的影响未验**。重点测含 `%`、`+`、`@` 的参数。
6. **`expo-audio@58` 的 `AudioPlaylist` 是否能承载 native-player 的语义未验**。这是升级后的独立 spike，不要混进迁移 PR。
7. **`react-native-worklets` 0.13.1 vs SDK 58 bundled 0.13.0**：当前不是直接依赖，若 `expo install --check` 或 Metro 报错，按 0.13.0 钉。

## 8. 与旧文档的关系

- `docs/research/2026-10-26-audit-residual-lifting-conditions.md` §1.4 的结论（SDK 58 解除 `decode-uri-component` 链）**仍成立**；但其中引用的 `expo-router@58.0.26` 已过时，当前是 `58.0.30`，依赖表仍无 `query-string`。§1.2 的 `node-forge` 已被 #738 的 `1.4.3` 取代，不要再按旧表判断。
- `docs/adr/2026-09-29-dependency-update-governance.md` 的「2026-11-07 复核」与本次 `origin/master` 读数一致：3 high，全部是 decode 链。SDK 58 后应重跑，不以旧读数直接关闭 #667。
- 该 ADR 的「override 越界维护义务」同样适用于 #738 的 `glob@^13 → 14.0.4`、`minimatch@^9/^10 → 11.0.5`；SDK 58 的 `@expo/cli@58.1.19` 仍声明 `glob ^13`，升级后要重跑 `expo start` / `expo export` / `expo install --check`，不能假设旧 override 在 58 下自动安全。
- `expo-doctor` 仍不宜当门禁：ADR 已记录它在「根 overrides 的 Metro 精确版本」与「已提交原生目录 + CNG 反向」两处有设计性红；SDK 58 升级后可以把它的输出当线索，但不要把它接成 required check。
- `docs/adr/2026-09-29-native-playback-ownership.md` 的 I3（一个 app 只有一个 MediaSessionService）、I6（推进不依赖 JS 定时器）、I8（不跑 prebuild）在 SDK 58 下继续有效；本次评估没有发现需要改这些决策的证据。
- `docs/adr/2026-09-29-ci-verification-boundary.md` 的「原生只在发版期构建」不变；本迁移必须额外做一次 release dry-run，因为 PR CI 不会编译 Kotlin/Gradle。

## 9. 官方来源（访问日期 2026-11-07）

| 来源 | 用途 |
| --- | --- |
| [Expo SDK 58 changelog](https://expo.dev/changelog/sdk-58) | React Native 0.88、Node 22.13、Expo Router 58 变更、precompiled expo-modules-core、R8 默认、File.write async、Notifications 默认 handler |
| [Expo SDK 版本表](https://docs.expo.dev/versions/latest/) | SDK 58 = RN 0.88 / React 19.3.0 / RN Web 0.21 / Node 22.13.x |
| [Expo SDK 升级指南](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/) | `expo install --fix`、CNG 目录删除步骤、Expo Go 只支持最新 SDK、旧 SDK 兼容窗口 |
| [Expo Router SDK 57 → 58 迁移指南](https://docs.expo.dev/router/migrate/sdk-57-to-58) | `initialRouteName` 移除、`unstable_settings.anchor`、Tabs 声明、`useFocusEffect`/`useRouter`、server output、async routes |
| [React Native 0.88 release](https://github.com/facebook/react-native/releases/tag/v0.88.0) | Metro 0.87.1、React 19.3.0、Strict TypeScript API、API removals |
| [media3 1.9.1 release](https://github.com/androidx/media/releases/tag/1.9.1) | Session notification command 修复、patch 级变更 |
| [Expo versions API](https://api.expo.dev/v2/versions/latest) | `expo ~58.0.23`、`react-native 0.88.1`、`react 19.3.0` |
| `expo@58.0.23/bundledNativeModules.json` | 各 `expo-*` / RN 生态包期望版本 |
| `expo-template-bare-minimum@sdk-57` / `@sdk-58` | Android 模板 5 文件差异 |
| `@expo/metro@58.0.0` / `react-native@0.88.1` 的 npm 依赖表 | Metro 0.87.1 的实际依赖边 |

## 10. 本仓证据索引

| 证据 | 位置 / 命令 |
| --- | --- |
| 当前版本基线 | `package.json`、`packages/mobile/package.json`（`origin/master` `cf7a5c4`） |
| 根 overrides | `package.json` 的 `overrides.metro` / `overrides.react-native` |
| Android 模板现状 | `packages/mobile/android/gradle/wrapper/gradle-wrapper.properties`、`gradle.properties`、`build.gradle`、`app/build.gradle` |
| native-player 版本约束 | `packages/mobile/modules/native-player/android/build.gradle` |
| Router 破坏点 | `packages/mobile/app/(tabs)/_layout.tsx` 的 `<Tabs initialRouteName="recommend">` |
| 单 MediaSessionService | `packages/mobile/android/app/src/main/AndroidManifest.xml` 的 I3 注释 + `native-player` 的 `PlayerService` |
| 发版构建 | `.github/workflows/release.yml` 的 `build-mobile`（Java 17 / Node 22 / `assembleRelease bundleRelease --no-daemon`） |
| audit 3 high | `npm audit --json --package-lock-only`（`origin/master`） |
| Dependabot 2 条 | `gh api repos/fuzz1og/mplayer/dependabot/alerts?state=open` |
| SDK 58 最小树 | `expo@58.0.23` + `expo-router@58.0.30` + `react-native@0.88.1`；lock 中 `query-string` / `decode-uri-component` ABSENT；audit 0 high / 5 moderate |
| Router 类型探针 | `expo-router@58.0.30` 下 `initialRouteName` 报 TS2322；`useFocusEffect` / `router` / refs 通过 |
