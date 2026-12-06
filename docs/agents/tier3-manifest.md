# tier3 订阅清单：判据与陷阱

> schema 是代码：`Tier3Source` / `Tier3Manifest` / `Tier3RequestSpec` 在 `packages/core/src/tier3/tier3Api.ts`，字段与默认值以那里为准。
> 本文件只记**代码看不出来的**判据：源归属为什么是安全边界、错误封套的判定顺序、聚合端点怎么拆。

清单是 MPlayer 自定义格式（不是生态公共格式），只接受 `version: 1`。仓库不内置任何端点，订阅地址不入库。

## `source` 是安全边界，不是标签

`url-resolver` 按歌曲 ID 直取，而 **ID 空间是源私有的**（QQ songmid ≠ 酷我 rid）：把 A 源的 ID 发给 B 源的接口，轻则查不到，重则返回**另一首歌的合法音频**——域名白名单与字节嗅探都拦不住。所以：

| 条目 | `source` | 行为 |
|---|---|---|
| `url-resolver` | 写了且匹配 | ✅ 只服务该源 |
| `url-resolver` | 写了但不匹配 | ⛔ 跳过（计入「跳过」统计） |
| `url-resolver` | **没写 / 不认识** | ⛔ **拒绝** |
| `search-then-resolve` | 写了且匹配 | ✅ 只服务该源 |
| `search-then-resolve` | 不写 / 不认识 | ✅ **通用兜底**（按歌名/歌手搜索 + 严格匹配，不存在 ID 错配） |

合法值与别名归一在 `SOURCE_ALIASES`（`tier3Api.ts`），由 `tier3Api.test.ts` 逐条钉住——**不要在这里抄一份**。不认识的值（`tidal`、拼写错误）视为未声明：它永不匹配任何歌，还会污染搜索候选的来源标记，最终报成「可能为 VIP/无版权」这种指错方向的错误。

设置页的「跳过」计数 = 因归属不匹配被跳过的次数，用来区分「源没命中」与「源被归属过滤」。**跳过与护栏拒绝都不进健康度**（跳过 = 我们没问它；护栏拒绝 = 上游内容与这首歌不匹配），只计数 + 写 trace。

## 跨源兜底的正确写法

若某条 `url-resolver` 的上游本身支持按 keyword 搜索（酷我类端点常见），它其实能服务任意来源——但**不能**靠「去掉 `source` 声明」达成：未声明的 `url-resolver` 会被直接拒绝，因为它的 `{id}` 来自原歌的私有 ID 空间。

正确写法是**改写成 `search-then-resolve` 并去掉 `source`**：补 `search` 段（`{keyword}` → 候选，`idPath` 取候选自己的 id），`resolve` 里的 `{id}` 即该候选自己的 id（不跨 ID 空间，故合法）。保守做法是保留原有按源条目、**另加一条同上游的未声明 `search-then-resolve`**。代价：它对每一首进 tier3 的歌都会被尝试（多一次搜索请求），错播风险由歌名 + 歌手精确匹配护栏兜住。

## 聚合端点：一条端点服务多个源

`source` 是**单值**。同时支持 QQ/网易/酷我的聚合 API（例如 `?types=url&source=tencent&id={id}`）必须**拆成多条条目**，各自声明一个 source 与对应参数：

```json
{
  "id": "gd-qq",
  "kind": "url-resolver",
  "source": "qq",
  "allowedDomains": ["music-api.gdstudio.xyz", "*.gdstudio.xyz"],
  "resolve": { "url": "https://music-api.gdstudio.xyz/api.php?types=url&source=tencent&id={id}&br=320", "responseJsonPath": "url" }
}
```

上游参数要写**它自己的**词汇表（GD 认 `tencent`，不认 `{source}` 传出的 `qq`）。不想逐源拆就放一条不声明 `source` 的 `search-then-resolve`。

## `{id}` 的形态差异用 `idNormalize` 归一

`{id}` 是源站真实 ID（剥掉 `kuwo:` 这类源前缀后的值）。上游要的形态与 MPlayer 不一致时（酷我直连产出 `MUSIC_<数字>`，第三方酷我接口只认裸数字），用 `idNormalize.stripPrefixes` 归一——**不要把源站特例写进上游参数，也不要指望执行器猜**。它只影响模板填充，不改 `Song.id` / 身份键 / 已持久化数据。

## 业务错误封套：先取值、后判封套

上游常见「HTTP 200 + `{code, message}` 业务封套」。tier3 的顺序是（#400）：

1. 先按 `responseJsonPath` 取候选 URL，并过 `allowedDomains`；
2. **只有在取不到可用 URL 时**，才检查顶层 `code`（非 0 数字）+ `message`（非空字符串），命中则记 warn「上游返回错误」，用于区分「上游挂了」与「无此歌」。

因此 `{"code":200,"message":"成功","url":"…"}` 这类用 HTTP 风格 code 表达成功、同时带 `message` 的上游不会被误判——响应里有没有合法直链才说了算。

## `redirect` 响应只改「候选从哪来」

`responseKind: 'redirect'` 取 transport 的重定向终点 URL，用于 302 直跳音频的端点（响应体是音频字节，无法 JSON.parse）。**域名白名单、64KB Range 嗅探、分级护栏对最终 URL 照常执行**，所以 `allowedDomains` 要写**最终音频域名**；未发生重定向（终点 == 请求 URL）或终点不在白名单 → 未命中。

## 兜底护栏的判据在代码里

分级证据链（L1 源自带时长 → L2 音频头 → L3 体积÷码率 → L4 仅文本 → L5 仅 source 声明，判据 ±2s）的唯一实现在 `shared/playbackGuard.pickDurationEvidence`，各等级含义见其 JSDoc。三条不可由类型表达的口径：

- **不过护栏不静默播**：换下一个候选源；全部不过 → 走既有失败链路（返回空 URL）。
- **tier3 只替换流 URL，绝不铸造新身份**：队列 / 收藏 / 历史 / 本地歌单零改写。
- **`direct` 模式下直连抛错仍不回退 tier3**（来源开关语义不变）。
