# Git workflow: issue → worktree → PR

分流规则、分支命名、文档直推的判据见 `AGENTS.md` 的 Git 一节——那条规则由 `.githooks/pre-push` + `scripts/push-policy.mjs` 机械执行。本文件只记流程与踩过的坑。

## 1. 认领工作

- 动手前确认有对应 GitHub issue；没有就先建（命令见 `issue-tracker.md`）。认领已有 issue 就 assign 自己。
- issue 标题用模板预置前缀（`[Bug]:` / `[Feature]:` / `[Perf]:` / `[Tooling]:` / `[Chore]:`），**不要**套 `type(scope)`——那套只用于 commit 与 PR 标题。
- 跨端契约、IPC 协议、来源路由这类架构取舍：先写 ADR（`docs/adr/`）再动工。

## 2. 开 worktree

```bash
git fetch origin
git worktree add .agents/worktrees/<slug> -b <type>/<slug> origin/master
```

- 一个任务一个新 worktree + 新分支；不在旧分支上叠新工作。
- **分支名要在第一次 `git push -u` 之前定对**：推上去之后改不了 PR 的 head。`gh pr edit` 没有 `--head`，API `PATCH /pulls/{n}` 传 `head` 会**静默忽略**（返回 200 但 `head.ref` 不变）。唯一可行路子是关掉旧 PR、用新分支名重开，代价是丢掉原 PR 编号与评论线程。
- **worktree 不继承 `node_modules`，hook 也不替你装依赖**：linked worktree 共享主 clone 的 `core.hooksPath`，所以 pre-commit 会跑，但缺依赖时它会在 `npx tsc` 处失败。进入先 `npm ci --ignore-scripts`；按提示装依赖，不要 `--no-verify`。
- **跳过依赖安装会让类型检查静默对着主克隆的 core 跑**：没有自己的 `node_modules` 时 `@mplayer/core` 会沿目录向上解析到主克隆，于是 `typecheck` 检查的是**主克隆的 core**——改了公开接口却全绿（或反之报一堆莫名其妙的错）都出自这里。只做局部验证时**以 CI 为准**。
- **rebase 到动过 `packages/core` 的新 master 之后必须重跑 `core:build`**：Metro 吃 `dist`、TypeScript 吃 `src`，两条路不一致时 typecheck 与 CI **全绿**，真机却崩在第一个用到新导出量的地方（#507 实测：`Render Error: Cannot read property 'row' of undefined`）。
- **Metro 必须在 `packages/mobile` 里起**，不要在 worktree 根目录跑 `npx expo start`：根 `package.json` 的 `main` 指不到 app 入口（`ConfigError: Cannot resolve entry file`），且 Expo 会顺手改写根 `tsconfig.json`（`extends` 改成 `expo/tsconfig.base`）——记得 `git checkout -- tsconfig.json`。
- **`scripts/*.sh` 现在全是 shim**（各自 `exec node` 同名 `.mjs`），验证、设计 lint、发布与真机流程都已迁到 Node（#500 / #502），CRLF 不再影响任何一条流程。
- 调试/测试必须在 worktree 内构建运行，不要 cd 回主克隆（缓存不一致难排查）。

## 3. 实现并验证

在 worktree 内跑 `npm run verify`（Windows 用这条，见 `docs/agents/testing.md` 的环境坑），全绿才算完成。真机验收按改动面定层级：改 `packages/mobile` / `packages/core` 的 PR 必须附真机结论与**证据图**（固化断言跑 `npm run mobile:e2e`）；改 `src/main` / preload / IPC 契约 / 托盘 / 打包更新器必须是**真 Electron 或打包产物**——浏览器 + stub `window.electronAPI` 只证渲染层几何。Evidence 里写明证据来自哪一层（真 Electron / 打包产物 / Chromium+stub / 真机 + 哪个 runtime）：**没写明就等于没验**；没做就照实写「未做 + 原因」。分层判据见 `.agents/skills/runtime-verification`。

## 4. 提交

- 一个 commit 讲一件事；纯格式化/重命名不与行为改动混提。
- **已推送的分支只追加 commit**：`--amend` 后强推会让 reviewer 的评论线程对不上行。
- commit 里关联 issue（`Closes #N`，合并时自动关闭）。

## 5. 开 PR

正文按 `.github/PULL_REQUEST_TEMPLATE.md` 的三段（Summary / Evidence / Merge Danger）写——**模板是唯一事实源**，`gh` 不会自动套模板，也别把模板文件本身当 `--body-file`。

- **面向人写，不写工作日志**：先给结论（改了什么、要 reviewer 做什么），再给细节；取舍与方案对比写 ADR，排查过程写 issue 评论，正文只留 reviewer 决策所需。
- **`--base` 必须是 `master`**：`ci.yml` 的 `pull_request.branches` 只认它。
- **自动关闭 issue 靠关闭关键字**：`Fixes #N` / `Closes #N` / `Resolves #N` 单独一段，别粘在中文标点后面。合并前 `gh pr view <N> --json closingIssuesReferences` 自查。
- **验收证据图**传 PR 正文或验收评论（`gh pr edit <PR> --attach '<png>#<图注>'`），图不入库；**活文档长期引用的产品图反过来必须入库**（放 `docs/assets/`）。判据是「有没有长期正文引用」，不是「是不是截图」。附图后读回来逐个验引用。
- **验证以 CI 为准**：`check` + 四个 `test` + `expo-check` 绿是硬门槛。
- **CI 绿后停在人审**：agent 不自行合并、不设 auto-merge。
- **分支可能被并发会话动过**：`--force-with-lease` 被拒（`stale info`）就是「远端有你没见过的提交」——先 `git log --oneline HEAD..origin/<branch>` 看多了什么，再决定 merge 还是真的覆盖。
- 开 PR 前先合入最新 `origin/master`，冲突就地解决。行为/命令/架构有变化的，同一个 PR 里更新 `AGENTS.md` / `GLOSSARY.md` / 相关 ADR。

## 6. 人工合并后清理

```bash
git pull origin master
git worktree remove .agents/worktrees/<slug>
git branch -d <type>/<slug>
git push origin --delete <type>/<slug>   # 远端未随合并自动删除时
```

squash 合并后 `-d` 会报未合并，用 `-D`。
