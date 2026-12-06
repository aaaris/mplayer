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

## 契约小节（被 skill 读取，勿删）

> 以下四节不是给本仓人看的说明，是**外部 skill 的读取接口**：`/triage` 读第一行标志，wayfinder 系列按最后一节操作。改它们等于改契约。

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

设为 `yes` 时，PR 走与 issue 相同的标签与状态，用 `gh pr` 等价命令。外部 PR 的筛选要用 REST 取 `author_association`（`gh pr list` 不暴露该字段）：

```bash
gh api "repos/{owner}/{repo}/pulls?state=open&per_page=100" \
  --jq '.[] | {number, title, body, labels: [.labels[].name], author: .user.login, authorAssociation: .author_association}'
```

只保留 `CONTRIBUTOR` / `FIRST_TIME_CONTRIBUTOR` / `NONE`（丢掉 `OWNER` / `MEMBER` / `COLLABORATOR`）。评论 / 标签 / 关闭用 `gh pr comment` / `gh pr edit --add-label|--remove-label` / `gh pr close`。

GitHub 的 issue 与 PR 共用一个编号空间，裸 `#42` 可能是任一种——先 `gh pr view 42`，失败再 `gh issue view 42`。

## When a skill says "publish to the issue tracker"

建一个 GitHub issue。

## When a skill says "fetch the relevant ticket"

跑 `gh issue view <number> --comments`。

## Wayfinding operations

`/wayfinder` 用这一节。**map** 是一个 issue，**child** issue 是它的票。

- **Map**：单个带 `wayfinder:map` 标签的 issue，正文装 Notes / Decisions-so-far / Fog。`gh issue create --label wayfinder:map`。
- **Child ticket**：作为 map 的 GitHub sub-issue 关联（走 sub-issues 端点的 `gh api`）。未启用 sub-issues 时，把 child 加进 map 正文的任务列表，并在 child 正文顶部写 `Part of #<map>`。标签 `wayfinder:<type>`（`research` / `prototype` / `grilling` / `task`）。被认领后 assign 给驱动的 dev。
- **Blocking**：用 GitHub **原生 issue 依赖**（唯一 UI 可见的表示）。加边：`gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`，其中 `<blocker-db-id>` 是阻塞者的**数据库 id**（`gh api repos/<owner>/<repo>/issues/<n> --jq .id`，**不是** `#number`，也不是 `node_id`）。GitHub 用 `issue_dependencies_summary.blocked_by` 报开放阻塞数（活的闸门）。依赖不可用时，退回在 child 正文顶部写 `Blocked by: #<n>, #<n>`。全部阻塞者关闭才算解阻。
- **Frontier query**：列出 map 的开放 child（`gh issue list --state open`，范围限于该 map 的 sub-issues / 任务列表），丢掉有开放阻塞（`issue_dependencies_summary.blocked_by > 0`，或 `Blocked by` 行里还有开放 issue）或有 assignee 的；按 map 顺序取第一个。
- **Claim**：`gh issue edit <n> --add-assignee @me`——这是本次会话的第一次写操作。
- **Resolve**：`gh issue comment <n> --body "<answer>"`，再 `gh issue close <n>`，然后把上下文指针（gist + 链接）追加到 map 的 Decisions-so-far。
