# Issue tracker: GitHub

Issue 与 PRD 都放 GitHub issues，用 `gh` CLI 操作（它按 `git remote -v` 自动推仓库）。

## 命令

- 建：`gh issue create --title "..." --body "..."`（多行正文用 heredoc；`gh` **不会**自动套模板，正文自己按 Form 字段填，不适用的字段连标题一起删掉，别留空 `###`）
- 读：`gh issue view <n> --comments`
- 列：`gh issue list --state open --json number,title,body,labels`
- 评论 / 标签 / 关闭：`gh issue comment` / `gh issue edit --add-label|--remove-label` / `gh issue close --comment`
- 读上游仓库文件：`gh api repos/<owner>/<repo>/contents/<path> -H 'Accept: application/vnd.github.raw'`。本机 `web_fetch` 打 `github.com` / `raw.githubusercontent.com` 会直接失败、jsdelivr 会被 cross-origin redirect 拦住，别在这条路上连试三次。
- 列本仓文件用 `git ls-files`（天然排除 `node_modules` 与未跟踪文件）。

## 写 issue

- **先给结论，再给证据**：第一段说清「谁遇到什么、期望什么」；`文件:行` 只在 reviewer 真要去看时给。
- **正文 ≤ 30 行**：根因分析、方案对比、实测数据写评论或 `docs/research/`，正文只留问题与验收标准。
- **复现路径是硬要求**：凡立 issue（含 `[Chore]` / `[Perf]` / 取证票），`## 复现步骤` 必须给能照着跑通的命令或代码，并回答「是否可稳定复现」。取证类还要写清**在哪个 runtime、用什么手段、拿到哪一层证据**（单元 / jsdom → Chromium+stub → dev build → 真机 → 打包产物，见 `runtime-verification` skill），并区分「预置样本」与「真实链路」。
  - 反例 #634：记「本机拿不到 QQ/酷狗签名直链」，实为探针没注册直连客户端 + `searchSongsRouted` 第二参是 `page` 不是 `source`。**没有可跑通的复现步骤，就无法区分「环境不行」与「我没接对」**。
- **无出处的断言不得当事实传播**：「某源严格防盗链」「某 CDN 会 403」这类外部行为断言，写进注释 / ADR / issue 之前必须带可复核证据（抓包、A/B、官方文档），否则标为**推测**并留验证入口。断言一旦进 ADR 就会被后续 PR 反复引用，没人再回去查源头。
  - 反例 #647：一句无出处的「酷狗/QQ 严格、网易云宽松」注释撑起整条立项链；2026-10-16 用 9 个真实 URL × 5 臂 = 45 次请求全部 200 且逐 URL 字节一致——**前提从未被证实**。注释侧现在由 `scripts/claim-lint.mjs` 机械拦。

## Agent brief（`ready-for-agent` 的契约）

issue 移到 `ready-for-agent` 时补一条评论，作为 AFK agent 的唯一权威规格（正文与讨论只是背景）：

- **不写文件路径、不写行号**（会腐烂）——写接口、类型、行为契约；
- **完成标准可验收**：每条能判「做了 / 没做」，不接受「理解到位」这类措辞；
- **范围边界明确**：哪些明确不做、去哪张票；
- **写行为，不写实现步骤**。
