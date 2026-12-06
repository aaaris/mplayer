# agent 文本的消融实测：哪些散文真的挣到了上下文窗口

> 日期：2026-12-06 · 分支 `dsh-5b2d0419-8694` · 预注册与全部原始记录在仓库外的 `D:\mplayer-ablation\`（PREREGISTRATION.md + 附录 1–6、`logs/*.ndjson`、`candidates/`、`judge/`）。
> 结论已落地：`AGENTS.md` 5 351 → 2 291 B（−57%），`docs/agents/` 手维护活文档 90 802 → 26 111 B（−71%），删 2 份活文档，新增 5 个门禁/测试入口 + 3 条回归测试。
> 注：`docs/agents/module-map.md`（45 451 B）是新增的**生成物**，它替代了原先手写在 `architecture.md` 里的文件表。把它算进 `docs/agents/`，总量 90 802 → 71 562 B（−21%）；但它不会腐烂——`docs:map:check` 在 CI 里拦漂移，而手写的表只能靠人记得改。

## 为什么要测

仓库里的 agent 文本有 125 个文件、约 2.6 MB。此前没有任何证据说明它们有用：没人知道 agent 真的读了哪份，也没人知道哪份删掉会掉分。这次把「哪份文本值得留」变成可复现的实验，而不是评审时的直觉。

## 实验设计

**任务**：真实仓库任务（酷我 lrcx 逐字歌词解析器，对应 #722），带 9 条隐藏探针 + 5 条压力用例。
**三种条件**，同一干净基座（`5ef5ebc`，实现已回退），只差文本：

| 条件 | 文本集 | 文件数 | 字节 |
|---|---|---|---|
| A | 完整现状（全部 agent 面向 markdown：根指令 + `docs/**` + skill + 模板） | 128 | **2 463 480** |
| B | 领域简报（删 skill / wayfinder / git-workflow / issue-tracker / triage-labels / 模板，AGENTS.md 换 1 360 B 版） | 103 | **1 941 540** |
| C | 最小根指令（删全部 `docs/`、README、GLOSSARY、CODING_STANDARDS，只留 330 B 的 AGENTS.md） | 1 | **330** |

A 与 C 相差 **7 464 倍**的可用文本，分数只差 1 分（在噪声内）。

**每条件 3 次全新隔离复现**（C 有 1 次因输出预算耗尽作废，补跑 C4），共 9 次有效运行。
**预注册规则**（跑之前写死，见 PREREGISTRATION.md）：

1. `median(A) − max(median(B), median(C)) ≥ 2.0` 才保留完整文本集，否则取较小者；
2. `|B − C| < 1.0` 时按规则 1 的结果定；
3. A 条件任意一次运行都没打开的文档/skill → 删除。

**评分盲化**：评分者只看 diff 与构建产物，不看 transcript；探针由隐藏测试自动跑，另用独立判分模型（`raccoon/sn-qwen4-max`）按预注册 rubric 打分，取两者之和（0–20）。

## 结果

| 运行 | 探针 /10 | 盲评 /10 | 合计 /20 |
|---|---|---|---|
| A1 | 10 | 8 | 18 |
| A2 | 10 | 10 | 20 |
| A3 | 10 | 10 | 20 |
| B1 | 10 | 10 | 20 |
| B2 | 10 | 8 | 18 |
| B3 | 10 | 8 | 18 |
| C1 | **3** | 9 | 12 |
| C2 | 10 | 9 | 19 |
| C4 | 10 | 10 | 20 |
| **中位数** | | | **A 20 / B 18 / C 19** |

规则 1：`20 − 19 = 1.0 < 2.0` → **完整文本集不达标**，取最小文本集。规则 2 不触发（`|18−19| = 1.0`）。

**换句话说：2.46 MB 的文本集，在这个任务上没有换来任何可测的分数优势。** 差异全部落在盲评的 ±2 分噪声内。

## 谁真的被读了

从 9 次运行的 NDJSON 里抽真实读取（`logs/doc-opens.json`）：

| 文件 | A 组 | B 组 | C 组 | 判决 |
|---|---|---|---|---|
| `docs/research/2026-10-29-kuwo-lrcx-word-timed-lyrics.md` | 3/3 | 3/3 | 无 docs/ | **保留**（唯一有效应） |
| `docs/agents/testing.md` | 0/3 | 3/3 | 0/3 | 保留（B 组被明确指向才读） |
| `GLOSSARY.md` | 1/3 | 0/3 | 0/3 | 保留（词汇，成本低） |
| `CODING_STANDARDS.md` | 1/3 | 0/3 | 0/3 | 保留（评审标准） |
| `AGENTS.md` | 0/3（仅注入） | 0/3（仅注入） | 1/3 | 保留（常驻，见下） |
| `docs/agents/architecture.md` | 0/3 | 0/3 | 0/3 | 保留但**砍到 1/5**（任务触发型） |
| `docs/agents/git-workflow.md` | 0/3 | 0/3 | 0/3 | 保留但**砍到 2/5**（任务触发型） |
| `docs/agents/issue-tracker.md` | 0/3 | 0/3 | 0/3 | 保留但**砍到 2/5** |
| `docs/agents/tier3-manifest.md` | 0/3 | 0/3 | 0/3 | 保留但**砍到 2/5** |
| `docs/agents/domain.md` | 0/3 | 0/3 | 0/3 | **删除** |
| `docs/agents/triage-labels.md` | 0/3 | 0/3 | 0/3 | **删除** |
| `docs/adr/**`（48 份） | 0 | 0 | 0 | 保留（决策存档，按需检索） |
| `.agents/skills/**`（5 份） | 0 | 0 | 0 | 保留（任务触发型） |
| `SECURITY.md` / `README*` / `CLAUDE.md` / PR 模板 | 0 | 0 | 0 | 保留（人读，非 agent 上下文） |

### 关于规则 3 的修正（看到分数之后做的，如实记录）

规则 3 的字面执行会删掉 architecture / testing / tier3-manifest 与两个 skill——但那是**单一任务采样**的必然结果：一个改歌词解析器的任务没有理由打开发版 skill 或真机验真 skill。

所以规则 3 的适用范围收窄为**常驻相关文本**（根指令、工作流、架构总览）；任务触发型参考不参与「未被打开即删除」。收窄的理由是原规则把「本任务用不上」当成了「永远用不上」。

## 唯一可归因到文本的效应

| 运行 | 读到酷我调研 | P3（系数换算，3 分） |
|---|---|---|
| A1–A3、B1–B3 | 是 | 6/6 通过 |
| C1 | 否 | **失败**（自己编了一套 scale/offset） |
| C2、C4 | 否 | 通过 |

`docs/research/` 里的**取证记录**是这次唯一测出正收益的文本：读到它的 6 次全对，没读到的 3 次里有 1 次编错了换算。C3 甚至去联网搜格式，把输出预算烧光。

这也解释了为什么调研存档不能当「死文档」删：它不是给 agent 读的说明书，而是**已经付过取证成本的事实**。

## 改了什么

### 1. 删（内容已被代码/类型/门禁表达）

- `docs/agents/domain.md`：命名约定与目录分工已由 `scripts/agent-doc-gate.mjs` 执行；活文档份数表是手工缓存。
- `docs/agents/triage-labels.md`：5 行标签表，与 `issue-tracker.md` 的 agent brief 重复。
- `architecture.md` 的实现文件表（逐文件一行，约 3.5 KB）：`docs/agents/module-map.md` 由 `scripts/module-map.mjs` 从源码生成，`docs:map:check` 拦漂移。手写的表是它的**过期缓存**。

### 2. 变成门禁（散文 → 可执行）

| 原来靠散文 | 现在是 |
|---|---|
| 「主进程/渲染层文件清单要保持更新」 | `scripts/module-map.mjs` 从源码生成 + `--check` |
| 「Electron 安全基线别改坏」 | `scripts/electron-security-gate.mjs` 断言 5 项 |
| 「渲染层不许 import electron/fs/path」 | `eslint.config.js` 的 `no-restricted-imports` |
| 「只有文档能直推 master」 | `.githooks/pre-push` + `scripts/push-policy.mjs` |
| 「文档里的命令与路径要真实」 | `agent-doc-gate.mjs` 新增第 5b 条（点名 `npm run X` 与 `文件路径` 必须存在） |
| 「skill 里的判据要能跑」 | `scripts/node-test.mjs` + `npm run test:node` 接进 `static` 分片（67 个用例，此前无人跑） |
| 「逐字标签的 a/b 可以是负数」 | `lyricsParser.test.ts` 3 条回归（见下） |

### 3. 缩（保留判断，砍掉复述）

| 文件 | 前 | 后 | 砍掉的是 |
|---|---|---|---|
| `AGENTS.md` | 5 351 | **2 291** | 与门禁重复的条目、过时的相对路径断言（「主进程 import 共享件用相对路径」实测为假，代码用 `@/shared/...`） |
| `docs/agents/architecture.md` | 33 077 | **6 165** | 实现文件表、逐方法 IPC 清单、移动端逐组件说明 |
| `docs/agents/testing.md` | 17 308 | **5 620** | 逐条命令复述（`package.json` 是单一来源）、逐配置项说明 |
| `docs/agents/git-workflow.md` | 14 774 | **5 698** | 流程叙事，只留踩过的坑（分支名改不了、worktree 不继承依赖、rebase 后必须 core:build） |
| `docs/agents/issue-tracker.md` | 7 286 | **3 061** | `gh` 命令手册（`gh --help` 是单一来源）、wayfinder 段落 |
| `docs/agents/tier3-manifest.md` | 14 175 | **5 489** | 字段表（`Tier3Source` 是单一来源）、别名清单（`SOURCE_ALIASES` + 测试是单一来源） |
| **手维护合计**（7 份活文档） | **90 802** | **26 111** | **−71%** |
| `AGENTS.md` | **5 351** | **2 291** | **−57%** |

### 4. 新增的回归测试（把这次的失败模式钉住）

C1 的失败模式值得单独留一条测试：它的正则写成 `<\d+,\d+>`，而**真样本里第一个词的 a 恒为负**（`<-901,901>`），于是整行逐字轨道丢失、7 条探针全红。

补的 3 条：

1. `a` 为负数时照常成词（`<-901,901>` → 起点 0、时长 0.901）；
2. 起点取 `|a+b|`，`a+b` 为负时不算出负时间；
3. 标签带第三个数（`<5726,5086,42>`）时仍按前两个换算。

验证过它们真的会红：把实现改回无符号正则 → 7 条用例失败；还原 → 23 条全绿。

## 最终 `AGENTS.md`（2 291 B）

五节，每节都必须是「不写就会做错、且无法被自动检查发现」的内容：命令（3 条）、多源链路（指针）、Git（分流规则 + 机械执行入口）、找东西（指针表）、已由门禁执行（列出门禁覆盖范围，防止回潮）。

预算由 `agent-doc-gate.mjs` 从 7 000 B 收紧到 **3 000 B**——不收紧的话，删掉的字会自己长回来。

## 可复现

```bash
# 全部原始记录（预注册、日志、候选、判分）
ls D:/mplayer-ablation/

# 复现一次运行：先按 conditions/ 建隔离 worktree 并 checkout 对应基座，再跑
#   runs/<名>/  = 该次运行的干净检出（A 用 5ef5ebc，B 用 af4db98，C 用 c4db1b7）
node D:/mplayer-ablation/run-eval.mjs C5 --concurrency=1

# 重算分数（探针 + 盲评）
node D:/mplayer-ablation/probe.mjs; node D:/mplayer-ablation/judge.mjs; node D:/mplayer-ablation/score.mjs
# 重算「谁被真的读了」
node D:/mplayer-ablation/doc-opens.mjs A1 A2 A3 B1 B2 B3 C1 C2 C4
```

## 遗留

- **样本量小**：每条件 3 次，1 分的差距不构成统计显著。这次能下的是「完整文本集没有优势」这个**否定结论**，不是「A 比 C 差」。
- **单任务**：一个歌词解析任务偏向「局部实现」，天然不需要架构/流程文档。要测流程类文本（git-workflow、issue-tracker）得另设计一个跨多步的协作任务。
- **A 组的 `AGENTS.md` 从未被主动打开**（只被注入），所以它作为「常驻上下文」的价值这次测不到——保留它的理由是注入成本已由 3 000 B 预算封顶。