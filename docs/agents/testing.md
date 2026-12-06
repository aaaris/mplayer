# 质量工具（tsconfig / ESLint / Testing）

跑验证或改测试配置时读此处。命令的单一来源是 `package.json`；本文件只记环境说不出来的东西。

## 四套件与验证入口

| 套件 | 配置 | 命令 | CI 分片 |
|---|---|---|---|
| Renderer + `src/__tests__` 顶层 | `vite.config.ts` 的 `test` 段（jsdom） | `npm run test:run` | `test (renderer)` |
| Main | `vitest.main.config.ts`（node + v8 coverage） | `npm run test:main` | `test (main)` |
| Core | `packages/core/vitest.config.ts`（node，走源码 alias，不需要 dist） | `npm test -w packages/core` | `test (core)` |
| Mobile | `packages/mobile/vitest.config.ts`（node） | `npx vitest run --config packages/mobile/vitest.config.ts` | `test (mobile)` |

`npm run verify -- <scope>` 是唯一入口（`scripts/verify.mjs`）；`all` = static + 四套件 + `expo`。CI 的 `check` / 四个 `test` / `expo-check` 都是它的包装。

- **`static` 分片的门禁顺序**：模块地图漂移 → `docs-gate` → `agent-doc-gate` → `electron-security-gate` → 注释门禁 → zod 漂移 → core 构建/类型检查 → lint → design-lint → claim-lint → node:test 套件 → 门禁登记 → 版本一致性 → 页面覆盖。哪条红就改那条规则，别绕过。
- **Android 原生 JUnit 只在本地跑**：`cd packages/mobile/android && ./gradlew :mplayer-native-player:test`，需 JDK 17 + Android SDK。原生构建被 CI 边界挡在 PR 之外（ADR `2026-09-29-ci-verification-boundary.md`），改 Kotlin 必须本地跑。
- **node:test 套件（`scripts/__tests__/` 与各 skill 自带的判据）在 `static` 里**：入口 `node scripts/node-test.mjs`（自己发现 `scripts/__tests__/` 与各 skill 下的 `*.test.js`，新增套件不用改配置）。
- **`e2e/` 与 `mobile:e2e` 都不在 CI**：桌面 Playwright 是本地手工回归；移动端一条龙见 `e2e/README.md`。
- **`expo` 是唯一会被上游弄红的检查**：Expo 发新期望补丁时会与仓库改动无关地变红，处置 `npx expo install --fix`。改动没碰依赖文件时判为上游漂移、只 warning（#717）。

## 本机环境的四个坑

- **不要用 `bash` 跑验证**：Windows 上 `bash` 常是 WSL 的 Linux bash，它会拿 Linux node 去用 Windows 的 `node_modules`，报错落在 `Cannot find module @rollup/rollup-linux-x64-gnu`，完全不指向成因。用 `npm run verify`，它起跑前自检平台。
- **`npm ci --ignore-scripts` 不下载 Electron 二进制**：之后 `electron:dev` / `electron:build` 会缺 `node_modules/electron/dist`。Electron 42 起移除了 `postinstall`，所以 `npm rebuild electron` 是空转——用 `npx install-electron` 或直接跑 `npm run electron:dev`（首次 import 触发按需下载）。
- **本机 `node_modules` 可能落后 lock**：凡要引用已安装版本下结论，先 `npm ci`，或只引用 lockfile。`verify` 起跑前会拦下这种树。
- **worktree 缺依赖时 `@mplayer/core` 会解析到主克隆**：`typecheck` / `typecheck:mobile` 于是在检查主克隆的 core（改了接口却全绿）。`verify` 会自证「消费者读到的 dist 就是本 checkout 刚构建的这份」。

## 回归测试必须「修前会红」

bugfix 的测试如果在修前代码上照样绿，它就不是回归测试（判据与反例见 `CODING_STANDARDS.md`）。固定五步：

1. 记下修前 sha（通常是分支基座）。
2. 先记绿：`npx vitest run <测试文件> -t '<用例名>'`。
3. **只回退实现文件**（测试保持新版）：`git checkout <修前 sha> -- <实现文件>`，或临时投毒关键行。
4. 再跑同一条命令 → **必须红**；红原文与退出码写进 PR 的 `Evidence`。
5. `git checkout -- <实现文件>` 还原 → 重跑确认绿 → `git status` 干净。

第 4 步不红 = 测试没钉住行为。最常见原因是下游还有一次同名写入把它覆盖了（#516 实测：跳歌路径写的游标被随后 `play()` 同步覆盖），这时要把实验改成能隔离那一次写入的场景。

## 原生发版构建（本机）

```bash
cd packages/mobile/android
./gradlew assembleRelease bundleRelease --no-daemon
```

- **深路径会撞 CMake 250 字符对象路径上限**：症状是 `ninja: error: manifest 'build.ninja' still dirty after 100 tries`（不是依赖坏了）。换短路径检出、给 worktree 加 `subst` 短盘符，或把 SDK 自带 ninja 换成 ≥1.12。Linux 不受影响。
- **原生依赖基线是 Expo SDK 期望版本**，判定 `npm run verify -- expo`；不要单独 bump `react-native` / `react-native-screens` / `safe-area-context` / `slider` / `svg`，要升就整族随 SDK 升。`expo install --check` 只看已装版本、不看 `package.json` 地板。

## 桌面手动驱动 Electron（agent / CDP）

`_electron.launch` 在本机会起出白屏（渲染层报 `renderer.bundle.js script failed to run`），退路是自己起 + `connectOverCDP`，四条前置缺一条就是白屏或「Electron 变纯 Node」：

1. **清掉 `ELECTRON_RUN_AS_NODE`**（DSH 会传给子进程）；`scripts/start-electron-dev.mjs` 已代为清理。
2. **`packages/core/dist` 必须新鲜**：Vite 吃 dist、typecheck 吃源码，dist 落后时只有渲染层控制台报 `does not provide an export named '…'`。
3. 手动 spawn 要带 `VITE_DEV_SERVER_URL=http://localhost:5174`，否则主进程 IPC sender 校验拒掉所有 IPC。
4. 路由是 **HashRouter**：`http://localhost:5174/#/hotlist/netease`。

起法：`node scripts/start-electron-dev.mjs --remote-debugging-port=9222` → Playwright `chromium.connectOverCDP('http://127.0.0.1:9222')`；截图走 CDP `Page.captureScreenshot`（`page.screenshot()` 在字体没就绪时会卡住）。
