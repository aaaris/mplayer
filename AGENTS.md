# MPlayer

跨平台音乐播放器：桌面 Electron + React，移动端 Expo/React Native；`@mplayer/core` 统一歌曲识别、播放地址解析与多源搜索（netease / qq / kugou / migu / kuwo / qianqian / soda）。

## 命令

- 验证唯一入口 `npm run verify -- <scope>`（`all` = static + 四套测试 + Expo 依赖），实现在 `scripts/verify.mjs`；分片与 CI 对应见 `docs/agents/testing.md`。
- 图标只改 `resources/icon.svg`，跑 `python resources/generate_icon.py` 重建，产物不手改。
- 改 `packages/core` 必须 `npm run core:build`（Metro 吃 `dist`，typecheck 吃源码）；**新增/改名导出**还要 `npx expo start --clear`，否则真机红屏 `undefined is not a function`。

## 多源链路

官方直连优先 → tier3 订阅源兜底。预解析门面 core `prefetchPlayableSong`，播放入口 `resolvePlayableSongRouted`；失败按 `explainPlaybackFailure` 归因，处置由 `shared/skipGuard` 单一决策。路由、时限分层、健康度定序、出网闸门见 `docs/agents/architecture.md` 的 `api/` / `shared/` / `tier3/` 三节；tier3 清单 schema 见 `docs/agents/tier3-manifest.md`。

## Git

**只有文档类改动可直接 push `master`（`*.md` 与 `docs/` 下的文件），其余一律建 worktree → PR → 等人工审核，不自行合并。** 这条由 `.githooks/pre-push` 与 `scripts/push-policy.mjs` 机械执行；分支名 `<type>/<slug>` 同受该钩子校验。worktree 放 `.agents/worktrees/<slug>`，进入后先 `npm ci --ignore-scripts`（缺依赖时修依赖，别 `--no-verify`）。流程与陷阱见 `docs/agents/git-workflow.md`。

## 找东西

规格 `docs/specs/` · 调研 `docs/research/` · 决策 `docs/adr/README.md` · 活文档 `docs/agents/`（含生成的 `module-map.md`）· 词汇 `GLOSSARY.md` · 评审标准 `CODING_STANDARDS.md`。

## 已由门禁执行（别在这里重复）

`npm run verify -- static` 已覆盖：Electron 安全基线（`contextIsolation`/`nodeIntegration`/preload 桥）、渲染层不得 import `electron`/`fs`/`path`/`child_process`、注释块 ≤3 行、注释里的外部行为断言须带出处、活文档路径与链接闭合、skill frontmatter、模块地图漂移、AGENTS.md 体积。规则变了改门禁，别改散文。
