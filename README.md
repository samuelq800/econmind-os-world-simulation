# EconMind World Simulation V2

This is the dedicated World Simulation V2 repository. It does not modify or
deploy the original EconMind main site. There is one authoritative World/Core
path; the product must not create separate ordinary-World and Season-1 economic
engines or hidden buffs.

## Season 1 release status (2026-12-04)

**Production: `HOLD`.** The [public World map](https://world.econmind.group/)
is a static preview, not a running economy. [PR #211](https://github.com/samuelq800/econmind-os-world-simulation/pull/211)
published the map update. There is no production `ADMITTED` receipt; the
ordinary-player command and final-receipt check has not run, and the Season 1
clock has not started.

- **Opening data.** The selected `BALANCED_2026_09_28_V1` package passed
  checks against its 86-file source manifest. The parent and child seed bindings
  and all 70 opening housing receipts were checked. This establishes package
  integrity, not admission or country-level authority.
- **V09.1 evidence.** The [no-deploy CI](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/47252432492)
  passed at `d8532ce8`. The December 4 direct-TLS receipt records TLS 1.3 on a
  disposable PostgreSQL 18.4 instance: a trusted hostname was accepted, and an
  incorrect hostname, an untrusted CA, and plaintext were rejected. Cleanup passed.
  Its V09 gate acceptance is explicitly `NOT_RUN`. The
  [read-only production catalog receipt](https://github.com/samuelq800/econmind-os/actions/runs/47251321952)
  covers catalog checks, not live runtime readiness.

**Still required before release:**

1. An effective [ADR-18](docs/architecture/decisions/ADR-18.md) forward decision
   applicable to the proposed production topology and verification method.
2. Formal approval of the exact production target and verification scope, with
   evidence for the intended managed connection and runtime identities.
3. Formal country-level authority records and verified readbacks for the
   490 pending items: 70 countries across team/seat assignments, facilities,
   resources, water rights, power, employment, and social assets. Only after
   the release prerequisites are satisfied can the controlled chain issue an
   `ADMITTED` receipt.

See the [independent review](docs/reports/V09.1/INDEPENDENT_REVIEW_2026_12_04.md)
and the authoritative [gate record](status/progress.json). This status summary
does not authorize publication or change either gate.

## Verified preparation checkpoint (2026-10-24)

`PREPARATION_ONLY_NOT_V09_2_STARTED`. [PR179](https://github.com/samuelq800/econmind-os-world-simulation/pull/179)
was normally merged as `2bafe7ca546f07d06251400b44fd33f2d3c0b977`, tree
`b368611d1adc39445a7eb264b1fb9bb667022a9c`, from tested candidate
`b5e3a3f056195f8d6042720e5b7c741f3d7d13c0` on actual main
`97b30b4a9c1ba23bc7e0db88dbd53f00bceab0cf`.

The [new exact-head final run](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/40092445988)
passed the complete official check: 5,330 tests passed, zero failed and 277
remained skipped. Its five new suites account for 182 of those passes, not 182
additional passes. Native authenticated and workerd/PostgreSQL roundtrips each
passed separately; both applicable automatic PR checks also passed. This is not
borrowed evidence from PR178 or the earlier 89-test isolated preview.

The 17 reviewed paths add coupon Core preparation, TEST_ONLY budget causal
correspondence, immutable Industry result evidence, an Industry historical-prefix
source port and the bounded COUNTRY_01 adopted-method reference. They do not
connect all six Offices to actual sources or production authority. See the
[fixed publication and six-Office follow-up](docs/reports/f-publication-20261024/README.md).

The existing automatic [static-preview deployment](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/40094524213)
succeeded for that merge. [World preview](https://world.econmind.group/) and its
sampled main script/stylesheet returned HTTP 200. This is bounded availability
evidence, not full visual/E2E acceptance, source adoption or World / Clock
activation. The older dated checkpoints below retain their original limits.

### Subsequent Industry and Social preparation merges

[PR181](https://github.com/samuelq800/econmind-os-world-simulation/pull/181)
merged Industry visibility types and result-consumer compatibility as
`ffff72d346f6792ec696a86f1eb8666f42d7cea0`; actual admitted-source emission
remains unprovided. [PR182](https://github.com/samuelq800/econmind-os-world-simulation/pull/182)
then normally merged the six-addition Social candidate consumer as
`f620e0fd21e31ab3c06aea75c66e06f716a3e516`, from tested candidate
`240572e38b82fb8eb1416b672382b74efd09bdd2`. Its tree
`1eac09cfb9315bf2201680252d1086ca9bcc16b7` equals both the tested and reviewed
candidate trees.

The [PR182 exact-head final run](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/40101814174)
reports 5,472 PASS / 0 FAIL / 277 SKIP. The new Social 55 are included in 5,472;
their nine Core date cases and eight separate CLI captures are not extra tests.
Native authenticated and workerd/PostgreSQL checks each passed separately.
The Worker consumer and fixed-file CLI are inert repository/CI previews, not
model adoption, a formal Social reader or actual PLAN/MATCH. Actual facts remain
null, readiness/authority flags false and the physical daily-attempt time gap
OPEN; original closures, permissions, seed and World / Clock are unchanged.
This Worker/data/test/tool-only merge did not trigger another static deployment:
the prior [Pages run](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/40098554527)
remains tied to `ffff72d346f6792ec696a86f1eb8666f42d7cea0`. This later
documentation update does not claim that code CI ran its own commit.

## Account and physical-reference publication (2026-10-23)

The independently reviewed construction candidate is
`bd3063821843c9eef432f21ad2db6fb2e4870817`, tree
`cc4945f1753f53ef9a47a140936a01e6ce0a9d6d`, including exact A ancestor
`9f995f35fc08d887d62cda063c67b159abf88c7a`. Its 23 paths supply offline
account declarations and 70-country physical references, **not adopted opening
state or completed six-Office operation**. Final verification is tracked by
[PR176](https://github.com/samuelq800/econmind-os-world-simulation/pull/176) and
[run 39971043026](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/39971043026);
these links are not a claim that checks, merge or deployment have completed.

- [Account construction V2](tools/unknown2544-a-accounts/README.md): run
  `node tools/unknown2544-a-accounts/construct.mjs --check`, or import
  `buildAccountOwnershipCandidateV2()` for the three exact UTF-8 documents.
  Version `AW_SCENARIO_DECLARATIONS_20261023_V2` supplies declarations and
  permission requirements, not real accounts, cash, subjects or grants.
- [Physical reference selector](tools/unknown2544-g-physical-opening/README.md):
  import `BUNDLE_REVISION` and `selectPhysicalReference` from
  `tools/unknown2544-g-physical-opening/reference-bundle.mjs`; select
  `{ bundleRevision: BUNDLE_REVISION, countryId: 'COUNTRY_02' }`.
  Revision `G_PHYSICAL_CONSTRUCTION_POINTER_V3` verifies fixed source bytes and
  reconstructs the selected ten-country chunk before returning one record.
  Economic candidate version 2 and source-pointer revision 3 are distinct.

The [handoff and six-Office dependency table](docs/reports/f-publication-20261023/README.md)
identify the next real consumer and execution work. A constructed reference,
method adoption, accepted original field, runtime admission, main merge and
deployment are separate facts. C owns the shared reference bridge; D owns fiscal
payment work. Neither interface grants production access, imports a seed, starts
World / Clock or changes the formal gate. All six Offices remain in scope;
Finance-only progress must not be reported as six-Office completion.

### C02 water-reference and six-role regression follow-up

The separately reviewed C02 implementation `ab12ef1ead17e59dec56d32dd597325ecad83787`
adds one reference edge only:
`createOriginalFieldConsumer({ mode: 'CONSTRUCTED_RECIPE_INTERMEDIATES_ONLY' })`
in [the existing shared bridge](tools/unknown2544-c-original-fields/bridge.mjs).
Its `read` accepts the exact COUNTRY_02 `waterPotableDeliveredMinimum` request
and three pinned byte buffers; use the
[bounded formal fixture](tests/world-core/c-country02-constructed-recipe-reference.test.ts)
for the complete input contract. This is not an adopted floor, actual delivery,
another country's applicability or an Industry/Social/Trade runtime consumer.

The independently reviewed
[six-role switch regression](tests/world-web/f-six-office-seat-switch-wiring.test.ts)
at `b63c57aa4a223cf399ca2580333e24b6be84e2ea` adds 31 TEST_ONLY browser-controller
checks covering every directed Office switch. It verifies old reviewed intents
cannot revive after switching roles; it does not prove real JWT/seat changes or
complete role business flows. Combined verification belongs to the successor
head, not PR176's parent-code CI. Missing actual fields and formal authority
remain unchanged.

## Owner-authorized resumption (2026-10-18)

负责人已直接恢复原 2544 缺口按既定 17 批的离线工具与权限工程；真实用户名单绑定
单列待定，不虚构任命、权限或实际来源。下方 2026-10-17 的停止快照保留为历史，
不再表示本轮所有工程必须停工；其旧检查、失败和证据边界不追溯改写。

UI 公开预览的审查、合并与静态发布，数据/金融来源采用，以及运行准入分别验收。
本说明不宣称 PR159 已发布，也不把 UI、fixture、工具或绿 CI 当作真实数据完成。
来源尚缺时继续 `BLOCKED` / `null`，原字段不因离线工具通过而关闭。
C300 后继候选的两项问题修复另行处理，未纳入本批已审工具集成。

本轮不执行生产 seed、SQL 或 grants，不启动正式 World / Clock，不提升正式 gate。
最终运行门槛仍只以 `status/progress.json` 及对应固定证据为准；后续集成与发布须
分别核实实际候选、适用检查和授权，不能继承旧快照的通过结论。

### Offline construction checkpoint (2026-10-20)

Verified main `c66ef3d65a2ea4b7f0601044425341df25a978f4` includes PR161, PR164,
PR165 and PR166. This is an engineering checkpoint, not a deployment or actual-data
adoption claim; older dated checkpoints retain their original evidence boundaries.

- [Water-operation input contract](tools/unknown2544-c-water-service/README.md):
  offline recovery and proposed service inputs, not adopted water quality,
  a national service floor or a complete operating cost.
- [Accepted-freight extractor](tools/unknown2544-c-transport-source/accepted-freight.mjs):
  one pinned reference event, not a national transport floor or an actual World receipt.
- [Two-case coupon extractor](tools/unknown2544/d-fiscal-source/extract-contract-coupon-fact.mjs):
  exact quoted-source coupon facts, not adopted legal obligations, payment or settlement.
- [Claim-source compiler](tools/g-claim-source-candidate.mjs) and
  [native claim association](apps/world-worker/src/preparation/native-claim-source-link.ts):
  source candidates and mirror/value links, not cash funding, admitted claims or spendable balances.
- Budget [typed intake and payload validation](apps/world-worker/src/intake/manual-office-command-intent.ts)
  are wired, but [consumption remains default-deny](apps/world-worker/src/preparation/durable-command-consumption.ts)
  (`SOURCE_RUNTIME_UNAVAILABLE`), without a positive budget source/factory.
  The [budget source domain](packages/core/src/commands/finance-budget-source-transition.ts)
  remains unregistered `TEST_ONLY` semantics. The
  [callback-scoped lineage view](apps/world-worker/src/persistence/validated-canonical-lineage.ts)
  uses the existing Worker reader/executor and expires with its callback. It is read-only
  preparation, not source admission, locks/isolation proof or permission to commit.

C7 inert Reserve and the two offline repair additions are reviewed inputs to the
current final candidate, composed by F. They belong to this final composition, not
a separate future construction batch; final candidate checks and a normal merge
remain separate gates. Their inert/offline scope is not actual source adoption or funding.
Old guardrail, fixture and full-CI passes do not establish actual source completeness,
cash, permissions or a production execution path. Original-field closures in the
2,544-gap ledger remain **0**; missing actual inputs remain `BLOCKED` / `null`.
Real user/office roster binding remains pending. Production seed, SQL/grants and the
formal World / Clock are not enabled by these integrations; formal gate status remains
owned by [`status/progress.json`](status/progress.json).

## Current delivery and stop checkpoint (2026-10-17)

当前已核实的功能主线是 PR156 合并提交
`27e7046cdd1e241ed53c9c41a7c020decda9e2d5`，tree 为
`e5b80edff6b83c1df09d757e0c106f5d0045c9d0`。后续 README-only 提交不代表新增功能。
下方更早日期的 checkpoint 均保留为历史证据，不作为当前运行或发布状态。
正式 gate 仍只以 [`status/progress.json`](status/progress.json) 为准；本次说明不提升 gate。

### 已交付与尚未合并

| 范围                                                                         | 已核实结果                                                                                                  | 不代表什么                                                                |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [PR154](https://github.com/samuelq800/econmind-os-world-simulation/pull/154) | 危机页语言连续性修复已独审、合并；适用 CI、限定桌面/手机检查及静态发布完成                                  | 不是全站翻译、70 国/420 视图或私人危机功能全验收                          |
| [PR155](https://github.com/samuelq800/econmind-os-world-simulation/pull/155) | F 的 inert Reserve 阶段/生命周期协议已独审并合并为 `c1685db`；完整主测试 4236 PASS / 0 FAIL / 271 SKIP      | 不提供真实 source、SQL 观察、writer 权限或 UNKNOWN 恢复                   |
| [PR156](https://github.com/samuelq800/econmind-os-world-simulation/pull/156) | D 的预算创建/批准纯域规划、历史一致性及未准入 carrier 已独审并合并为 `27e7046`；包出口/导入修复通过真实构建 | 不是实际受权批准记录、可支出预算或生产来源接入                            |
| [PR157](https://github.com/samuelq800/econmind-os-world-simulation/pull/157) | C 的 Reserve 一致性/重放实现及两项修复已独审；Worker portable return-type 修复也获源码窄审接受              | 仍是草稿候选；最终组合 CI、main 合并及发布须分别核实，不继承 PR156 的结果 |

PR156 的固定候选 `0b94442550e04d091112628635e8fe3f083ffd7f` 在
[完整 CI 38934582536 的 attempt 2](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/38934582536/attempts/2)
完成成功：主测试 4262 PASS / 0 FAIL / 271 SKIP，292 个文件通过、24 个文件跳过。
另有独立的 29 项 edge、40 项 boundary，以及两条各 1 PASS 的隔离 PostgreSQL 往返证据；
这些分组不混加为一次全套运行，也不证明六职位生产闭环。
attempt 1 超过 25 分钟被取消的记录、旧 TS6059/TS2883 构建失败及本地 pnpm
非预期依赖准备事件均保留，不追溯改成 PASS。

### 正式网站与数据连接边界

[World 网站](https://world.econmind.group/) 的 PR156 自动
[Pages 发布 38947590194](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/38947590194)
已成功，部署源为精确 `27e7046`。A 已完成三项新的公开静态回读：入口 HTML、
provenance 和 brand-shell JS 均为 HTTP 200，脚本字节与新 provenance 一致；
来源记录固定值为 `6f18b13680d943d9de02d6d232de5f267629a7791d150a333e208a3ae21872c3`。
这不是所有页面的现场遍历，也不是经济 API/Worker 发布或启用。

- 70 国已选源包 `BALANCED_2026_09_28_V1` 与地图展示已有公开读取链；
  34/34 数据集路由及目录的有限抽查通过，覆盖 HTTP/CORS、版本、声明 hash 与 DTO 结构。
  数组只抽首条记录，geography 只核分节目录；未宣称全部记录、原始远端字节或经济正确性验收。
- 公开源明确为 `liveWorldState=false`；源记录、proposal、静态 finance 和插图锚点
  不能当作可支出余额、已建成设施、已执行合同或私人权限。
- 主页保持公开世界预览，不公开操作台入口或私人经济状态；隐藏入口不是安全边界。
  危机参与以受权职位操作台为主，公开未绑定状态不得显示伪造任务或可执行权限。
- 仍缺真实受控 budget source 的创建/逐版本批准、来源定位与准入、完整同截止点 P/C/R、
  实际 writer/事务/锁序接入，以及真实 seat 下六职位的读写闭环。
  危机交付、贡献与系统模拟反馈仍需真实事件/回执支撑，计划和在途不计作已交付改善。
- `UNADMITTED`、`TEST_ONLY`、纯函数、类型修复、fixture 或绿 CI 均不关闭真实 UNKNOWN，
  不准入正式开局数据，也不产生真实 source/cache 观察或第二套权威经济状态。

### 本轮停止点

按负责人本轮指令：A、C 完成当前已分派交付并汇报后停工，不开启下一批。
A 的 PR156 静态发布回读已完成并停止；C 仅收尾 PR157 最终组合提交、CI 派发与
实际状态交接后停止。远端 CI 后续完成不自动授权继续合并、发布或施工。
本轮不导入生产 seed、不改变生产 SQL/权限/凭据、不启动正式 World 或 Clock。
这份停止快照不是删除尚未完成的产品需求；后续恢复须以固定交接与实际证据为起点。

## Retained preparation integration (2026-10-11)

PR135 已正常合并 G3A 修复与 B 审批锁序兼容，main 为 `5f104f1`，
四项适用 CI 全部成功。完整主测试集 3326 PASS / 237 SKIP；另有独立原生往返通过。
这仍是未启用的源码整合，不代表正式授权源、Clock 或经济世界已运行。
当前负责人已直接恢复“先待审改，再隔离 World Clock”的有限任务，
详见[两阶段执行记录](docs/exec-plans/REVIEW_THEN_ISOLATED_CLOCK_2026_10_11.md)。
既有停止快照保留为历史，不据此启动正式世界或重开无关任务。

### Retained PR134 checkpoint

[2026-10-11 已核实的 PR134 main 收官](docs/reports/start-ready-20261010/O/PR134_MAIN_CLOSURE_2026_10_11.md)。
B 来源组装/指纹修复与 D 精确列权限 guard 已经独审、组合回归及五项适用 CI，
正常合并为 `590b56b`。完整主测试集 3285 PASS / 221 SKIP；另有独立原生往返与
七项 supervisor 原生结果。SKIP 不是通过，源码合并不授予正式来源或经济启动权限。
G3A 空 source 修复、授权写入和两条消费链兼容仍各按独立候选收官，不继承本批批准。

[本批受审源码整合与 CI 收官](docs/reports/start-ready-20261010/O/BD_COMPOSITION_RECEIPT.md)。
PR133 已正常合并 G 的未挂载 slices1/2 与 A 的精确输入目录，main 为 `eb033a4`。
PR132 的 loopback 修复经 A 独审后，在真实 Linux PostgreSQL16.15 上完成七项原生测试、
四组 strict、启动与清理，并正常合并为 `5089a69`；原失败和 SKIP 不追溯改写。
本批候选继续整合 F 已关闭 F-B-01 的 B 来源组装代码，以及 E 独审批准的 D 列权限 guard；
组合回归 84 PASS，正式来源采用、writer/Clock/actor、六职位完整闭环及生产启用仍未建立。
G3A 和授权写入/消费链兼容修复是独立后继候选，不能继承本批批准或自动解除 HOLD。

[最新窗口收口与证据边界](docs/reports/start-ready-20261010/O/WINDOW_CLOSURE.md)。
PR131 的 A 金融计算、C 浏览器命令/session、D SQL lease supervisor 和 F 原恢复证据
分别经独立审查后，正常合并为 `27307a108ce5c0c3e2ce28e3776f8ba15ed73d3b`。
候选 `ed0e4df`、实际 CI checkout `8b565a5` 和该 main 的完整 tree 相同。
五项适用 CI 均成功；完整检查的主测试集为 3194 PASS / 163 SKIP，另有单独的
1-case native authenticated roundtrip。原报告格式 FAIL 保留，不追溯改成 PASS。
已有严格金融计算契约不等于真实补充来源采用、正式 seed 或 preflight/publisher 接通。
E/G 后继候选和 Oct10 地图视觉批次不在 PR131 中；地图仅受理本地固定树独审，未因此批准合并/发布。
生产数据库、权限、Worker/Clock 及正式经济世界没有随此次源码合并启用；Gate B 状态不变。

## Retained window closeout (2026-10-09)

[A–G、运行准备与六职位视觉收官回执](docs/reports/world-connection/O_WINDOW_SOURCE_CLOSEOUT_2026_10_09.md).
本轮各窗口交付已收齐。PR124 的完整固定源码范围经独立审查后正常合并为
`2fd51eac0930661511dc1076209df267ee58f6b5`；PR127 的六职位共用视觉及来源记录
经独审、最终组合 CI 后正常合并为 `1222e66ba99aa7ab808793ae7078f4b7a344af04`。
对应 Pages `37931924371` 已成功，正式域名 CSS 字节与批准原件一致。
六职位视觉覆盖共120模块，不等于六职位经济功能、420在线视图或正式开局验收。
本轮没有生产写库、seed/admission、经济/Clock 启动或 Gate B 状态变更。

## Retained runtime preparation checkpoint (2026-10-09)

[Cloudflare 运行环境交接（中文）](docs/CLOUDFLARE_RUNTIME_HANDOFF.zh-CN.md)：API 与内部
executor 的 HOLD 部署入口、共用 Supabase 目标、无账号本机/CI验证，以及负责人发布边界。
原 HOLD 候选交接记录了两个运行服务与15项真实云端检查；本轮收官未重部署或重跑这些检查。
原 HOLD 审查仅覆盖其固定范围；后续 PR124 整包审查与源码合并见上方最新回执。
生产数据库尚未连接，经济世界未启动；PR118 的源码合并不等于生产迁移发布。

## Retained collaborator handoff (2026-10-08)

[当前版本说明与协作交接（中文）](docs/HANDOFF_CURRENT.zh-CN.md)：包含同步分支、代码入口、
本地检查、实际发布状态与剩余阻塞。同伴负责仓库代码和测试，不操作 Cloudflare；
Cloudflare 发布由项目负责人负责。该历史交接记录时 PR124 尚未合入；现已正常合并，
更新 main 可取得已批准源码。下列历史 checkpoint 保留各自的证据范围。

## Retained opening-interface preparation (2026-10-09)

The Owner resumed bounded preparation to accept a real opening package and wire
existing interfaces. This is SOURCE_ONLY construction, not production startup.
[Opening/data-interface ownership and readiness plan](docs/exec-plans/OPENING_DATA_CONNECTION_READINESS_2026_10_09.md).

PR118 now normally merged as `3eb6e049d02a76e010cb5cb449d6d7151ae63573`;
candidate, actual CI checkout and main share tree `945c82b916da2ed28f64e4132cfa4d863df298d3`.
B source approval, all applicable checks and the actual complete check succeeded.
[Full-check artifact and merge receipt](docs/reports/world-connection/O_PR118_FULL_CHECK_MAIN_RECEIPT_2026_10_09.md).
Historical failures and runner-capacity cancellation below remain recorded.

The private opening-byte preflight, explicit nonactivated API composition and
trusted browser-session wiring are now normally merged in PR125 as
`56cdcfa9573464c64c7368571dea7c6abb8ffa24`. B/E/F approved their fixed scopes;
final trusted/atlas CI passed, and main matches the candidate's complete tree.
[Source merge receipt and exact opening-package connection points](docs/reports/world-connection/O_OPENING_INTERFACE_SOURCE_MERGE_2026_10_09.md).
Missing inputs remain blocked; formal
LC/FX/complete central-bank producer contracts are still absent. These interfaces
do not invent source values, grant seats, publish schema, admit a seed, mount a
production host or start an external Worker. The engine remains NOT_ACTIVATED
and Gate B PENDING. A package arrival alone is not a runnable-world guarantee.

## Retained formal-release checkpoint (2026-10-08)

[Current code closeout and the external opening/Worker handoff](docs/reports/world-connection/WORLD_V2_CODE_CLOSEOUT_2026_10_08.md).
The latest Owner instruction limits work to finishing and normally merging the
current candidates, then stopping for authoritative opening data and an external
Worker connection. No new feature programme or production startup is implied.

[Formal source integration, actual checks and remaining runtime dependencies](docs/reports/world-connection/WORLD_V2_FORMAL_RELEASE_CHECKPOINT_2026_10_08.md).
The Owner stopped further local preview/DEMO maintenance: work targets the
formal `apps/world-web`, API/Worker/Core and normal release chain. Existing user
preview services are not closed; isolated formal-code regressions remain valid.
Latest observed merged main before final schema closeout is PR123
`96217db583db4c1bd6ef74714b2e0a5ef6b7ed6d`, tree identical to fixed candidate
`d77d1f9`. E independently approved the explicit Office route; trusted
`37784975542` and atlas `37784975505` passed. Pages run `37785798701` was still
in progress at this freeze. PR122's separate checks and Pages `37784260654`
successfully delivered the reviewed drawer. PR121's positive intake and its
own checks/Pages run `37779992133` remain separate evidence. The preceding PR120's three
checks and Pages run `37777894945` also passed against their separate fixed head.
Static publication is not an economic API/Worker deployment or activation.
The original PR115 `bf2fa055` complete local check **failed** on two legacy
read-contract tests (2523 passed, 139 skipped). Both tests are now fixed without
broadening private-data access; the formal G+D composition passed the focused
32-test closure, separate 47 read/publisher/export and 45 consumer regressions,
strict types and static web build. The original whole-check failure is retained,
not relabeled as a new full pass. Opening-inclusive financial positions and their
current-admission server binding and browser consumption have independent fixed
source approvals. CI now covers these reads; the formal Pages build first builds
the public Core contract. The exact final PR115 candidate passed three provider
checks and was normally merged; Pages publication `37734036448` also completed
successfully. Live runtime-entry JS and shared CSS match exact release bytes.
These are formal static-source delivery, not economic activation or full gameplay.
PR116 also merged the independently reviewed manual-Office rejection boundaries,
Captain source-to-Draft preparation and native-test compatibility. Its fixed
candidate passed trusted runtime and atlas CI; main Pages publication
`37736879174` completed successfully. Official domain sources and positive
sole-consumer execution remain blocked.
No source-only, TEST_ONLY or green CI result admits official
opening state, activates production, completes six Offices or closes Gate B.
The latest Owner instruction limits this round to finishing and merging current
code, then waiting for authoritative opening data and an external Worker.
Historical D05 deferral is not a permanent construction blocker. The current
[activation work and concrete cutover prerequisites](docs/reports/world-connection/WORLD_V2_ACTIVATION_WORK_2026_10_08.md)
distinguish this authorization from missing source, identity and production
deployment evidence. The engine is **not activated**; Gate B remains PENDING.
The merged [reviewed runtime source composition](docs/reports/world-connection/O_FORMAL_RUNTIME_SOURCE_CLOSURE_2026_10_08.md)
is PR120. It includes independently
reviewed admission mechanisms, sole manual dispatch, Social SQL compatibility,
exact unregistered release policy, formal boot guards/provenance and strict
Office result delivery. Root's new result-chain 93, release-policy 60 and
boot/provenance/CI 74 focused checks passed; old provider failures are retained
separately from this composition's successful provider checks. A subsequent
independently reviewed positive manual-intake candidate passed Root's composed
132 assertions, with 14 native Social cases SKIP/NOT_RUN, and merged in PR121.
Its historical FINALIZED acknowledgement is not an economic COMMITTED receipt.
Separate PR118's earlier full check failed on an uncaught lifecycle transport
error despite passing 2698 assertions. Its reviewed cleanup is now composed;
the next full run `37780566377` failed three old Country/Office fixtures missing
valid committed receipts (2866 pass, 153 skip). A is making a bounded fixture
correction without relaxing production validation. These failures remain
separate; no candidate is presented as a production activation.
The explicit Office HTTP adapter is now normally merged source;
it does not register or start a production host. No further feature work
is included in this closeout.

## Retained integration snapshot (2026-10-07)

Latest merged-source checkpoint and separately dated construction addenda:
[Project-completion construction, actual merges, checks and remaining boundaries](docs/reports/world-connection/WORLD_V2_PROJECT_COMPLETION_CHECKPOINT_2026_10_07.md).
Last verified main is `ead5636a1c871e3a4d7f0d81518125f99fb5730b` (PR113).
The reviewed runtime integration branch adds Social/CB kernels, sparse CAS and
classified private-read/browser consumers; its fresh composed builds and 100
selected tests passed, followed by a separate default Social 31-test pass.
Independent closure and exact provider checks remain separate from main merge.
PR114 retains the separate 0023 SQL/selector candidate: source review does not
make its existing release callers ready. Historical CI failures are retained.
Reviewed financial opening bridge, fixed authenticated intake, Captain allocation,
production posting protocol and browser-safe contract export are merged. An
actual isolated PostgreSQL JWT-to-Reserve/Ship/Deliver-to-FINAL joint test passed;
this is not production activation or six-Office completion. Production posting
persistence still refuses unsupported schema before SQL. Source-based private
account visibility has a reviewed source candidate; opening-inclusive financial
positions and their server/UI binding are further fixed candidates under review.
Other Office runtime connections, admitted domain sources and complete official
financial opening remain genuine construction requirements.
Production host/activation (D05) remains explicitly deferred; Gate B is PENDING.

### Retained earlier October 7 integration snapshot

[22:05 main integration closeout and remaining runtime work](docs/reports/world-connection/WORLD_V2_MAIN_INTEGRATION_CLOSEOUT_2026_10_07.md).
The following earlier implementation checkpoint is retained with its original evidence bounds:
[D02 implementation, evidence levels and remaining construction](docs/reports/world-connection/WORLD_V2_FINANCIAL_IMPLEMENTATION_AND_VERIFICATION_2026_10_07.md).
Reviewed PR94 durable reference storage, PR95 actual human Owner provenance,
PR96 exact fuel-cap repair, PR97 source-audit records, PR98 full authorized read
provider, PR99 actual Owner/source adoption, PR100 isolated financial runtime
and lock-order repair, and PR101 physical opening projections are on main. The
[actual non-host decisions](docs/governance/OWNER_NON_HOST_DECISIONS_2026_10_07.md)
adopt full B=TGA, paired R, scoped opening reconciliation and physical-domain
rules. They do not supply missing amounts, admit a seed or start production.

The completed [source audit](docs/reports/world-connection/D02_D04_SOURCE_RESOLUTION_AUDIT_2026_10_07.md)
and [123-row matrix](docs/reports/world-connection/D02_D04_SOURCE_RESOLUTION_MATRIX_2026_10_07.json)
preserve their earlier fixed-baseline statuses; the
[later adoption crosswalk](docs/reports/world-connection/OWNER_MINIMUM_DECISIONS_AFTER_D02_D04_AUDIT_2026_10_07.md)
prevents repeated approval questions. Current
[remaining Owner/source inputs](docs/reports/world-connection/WORLD_V2_OWNER_ACTIONS_REMAINING_2026_10_07.md)
are completeness/denomination/identity evidence, not a reopened model choice.
Six Offices remain in scope. C's financial readback lock-order finding was
repaired, independently source-reviewed and merged in PR100. A fresh disposable
PostgreSQL 16.15 overlap regression passed one selected test; the ten other
cases were not rerun in that invocation. D's six-role projection UI, G's
authenticated financial intake and C's labour/social increment are separate
fixed candidates awaiting review/integration at this checkpoint. F's water
increment is also frozen for narrow review; A's financial carrier/seed bridge
remains under construction.
No Finance-only, source-only or TEST_ONLY pass closes the whole project.
Production host/activation (D05) remains explicitly deferred.

### Earlier October 7 source checkpoint

[Current source integration and remaining runtime connections](docs/reports/world-connection/O_ONLINE_SOURCE_COMPONENTS_2026_10_07.md)
records reviewed PR90/91/92. Opening reconciliation and the canonical Seed
bridge, real Supabase JWKS signature verification, and a PostgreSQL current
permission/seed/head facts reader are merged. They remain opt-in: no default
authenticated endpoint, user seat, admitted World, economic Worker or clock was
installed by these merges. Real local crypto and fixture SQL checks are not
production keys, TLS, deployment-role permissions or economic activation.

The opt-in HTTP read transport is also independently source-approved and
included in this update; its default route remains unmounted. Full server read
binding still requires durable seat and
admission records and exact projection/readback mappings. Human opening
economics and API/Worker hosting remain unresolved. Formal World is still
NOT_STARTED/HOLD; Gate B is PENDING. The October 6 public-source and HOME
evidence below is retained, not rerun or promoted to gameplay acceptance.

### Retained October 6 checkpoint

Current data-interface checkpoint:
[source connection and remaining write boundaries](docs/reports/world-connection/O_DATA_INTERFACE_CHECKPOINT_2026_10_06.md).
Eight current public reads passed, including country coverage, the 34-source
directory, exact finance/mineral/facility source identities and climate data;
the exact HTTPS Origin and credential-free CORS matched. Stale wiring-matrix
labels are corrected only to evidenced read-only scope. No import, production
permission change or economic activation followed. C and E are preparing the
same-World successor connection and policy operator; execution remains NOT_RUN
pending fixed-candidate independent review and a separate bounded authorization.

Latest bounded acceptance record:
[420 online HOME/source acceptance and runtime boundaries](docs/reports/world-connection/O_ONLINE420_PAGE_RUNTIME_2026_10_06.md).
The fixed published source `0ec30a28d19f4ae51d81edad42d0598c356dc127`
(Pages `37188781902`) now has accepted evidence for all 420 country/Office pairs,
840 desktop/mobile HOME cells and matching hashes for all 840 selected images.
Countries 01/70 reuse same-version prior evidence; the other 408 pairs were newly
traversed. Original failures, retries, late observations and body-read
INCONCLUSIVE records remain separate. This is HOME/read-only source acceptance,
not all HUD fields, every map pin, 120 Office modules, full gameplay or Gate B.

PR76's actual native PostgreSQL CI `37330480159` proves one isolated inventory
reservation (AVAILABLE4→2, RESERVED0→2 tonne, WorldVersion0→1 and one FINAL),
not payment/Ship/Deliver or formal 70-country activation. Reviewed PR80 combined
the bounded source deadline and explicit trusted staged UI entry, then merged
as `dcc921dbafd48d021dc1605ce7f1946b8b50b614`. Its current-base no-deploy CI
and independent code/binding reviews passed. The automatically triggered Pages
run `37347162279` completed SUCCESS on that merge SHA. Root's bounded native
desktop smoke of 01/Trade and 70/Finance confirmed correct hydrated country
views; the new runtime drawer shows no host and disabled execution controls.
Initial local-sample loading content and plain runtime-drawer styling remain
known limitations. This is not a repeated full420 acceptance of the new release.
Default published runtime host remains absent/fail-closed. The separate local
fixture's restricted permissions were actually installed and freshly read back;
complete preflight, opening seed, signed approval preparation and initial
projection passed. Browser enqueue/Worker/FINAL remain NOT_RUN: one attempt
stopped at a blank local page, then a reviewed continuation stopped at an agent
browser-control error before tab creation. Root's independent no-DB native
display check verified the corrected `.mjs` MIME and rendered page. The original
test command is now expired and must not be extended or replayed. See the
[actual local permission/runtime checkpoint](docs/reports/world-connection/O_LOCAL_PERMISSION_RUNTIME_2026_10_06.md).

Formal World remains NOT_STARTED/HOLD and Gate B PENDING. World/head/seed
binding, legal stock ownership, GCU interpretation, Treasury/central-bank
funding semantics, exact bank opening closure and the production execution
path remain separate conditions. No missing amount is invented, no combined
balance is counted twice, and proposed facilities are not treated as operating.

### Retained October 5 checkpoint

Latest connection checkpoint: [official interface connection](docs/reports/world-connection/O_OFFICIAL_INTERFACE_CONNECTION_2026_10_05.md).
The actual reader-v2 update `37136193366` is verified, and discovered Pages
publication `37188781902` already has `CONFIGURED_READ_ONLY` at
`https://world.econmind.group/`. A real country-01 Finance browser read matched
the exact Treasury/CB source field. PR #71's bounded remaining-data audit tool
is merged; its single authorized traversal completed with 511 HTTP200 reads,
303/303 new groups verified, 22 complete new datasets, 70 country details and
210 country associations. Together with the preserved 12 earlier dataset
results, this is mixed-version source evidence, not same-version full PASS.
G's bounded online checks cover countries 01/70 across all six Offices:
24 desktop/mobile HOME views, 12 selected desktop metric matches, 12 mobile
source-detail entries and four atlas returns. Offline provenance checks found
no missing mappings in 1,260 HOME metrics or 5,496 site fields. This does not
claim all-country online acceptance, live economic state or Gate B approval.
The October 3 checkpoint below is retained as history and is superseded only
within this new record's explicitly verified scope.

### Retained October 3 checkpoint

Code baseline: main `66d57ec3a2bfa47d2d2081ee746214c111795105` (October 2 UTC / October 3 Shanghai checkpoint).
The [October 2 integration supplement](docs/reports/delivery/WORLD_V2_INTEGRATION_SUPPLEMENT_2026_10_02.md)
updates the earlier [October 2 delivery report](docs/reports/delivery/WORLD_V2_DELIVERY_REPORT_2026_10_02.md) and
supersedes the dated capability summaries below. It separates code integration,
Pages publication, database publication, live API access and economic execution;
it does not replace the formal gate ledger in `status/progress.json`.

| Layer           | Verified scope                                                                                                                                                          | Remaining boundary                                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Official source | 87 source artifacts; all 34 JSON datasets mapped; 203 map-package files catalogued                                                                                      | Source preservation is not runtime economic adoption                                                                                                            |
| Supabase        | Balanced source and 0021 full-source permissions evidenced; actual readback 37036290594 confirms exact veto policies and ledger22 currently present                     | Original publication run remains UNKNOWN; current readback cannot prove missing historical full ACL/bucket comparisons. No LOGIN or economic activation         |
| API code        | Actual snapshot release 37130549747 passed: all 34 JSON bytes verified, new read-only Edge ACTIVE, GET/OPTIONS/CORS passed; old seven function identities unchanged     | Complete dataset/country API audit is in progress; Pages API configuration remains disabled. Source snapshot is not runtime state; old DB path remains HOLD     |
| Page code       | Responsive Root camera, role layout and partial mobile drawer fixes merged; original and post-fix 840 HOME images actually reviewed; bounded online c135 samples passed | Drawer glyph-prefix loss remains INCONCLUSIVE; mixed source labels/66 decorative cluster retained. API config disabled; no full gameplay or all-page acceptance |
| Opening / gates | Admission and transactional seed-readback code merged; PR #32 passed B review and exact-SHA full CI                                                                     | Six recorded opening-semantic gaps remain; Gate B remains PENDING                                                                                               |

Lobby entry and team/person/office assignment are intentionally deferred by the
owner. Public official-source connections can proceed without inventing those
assignments. Neither a green CI nor a merged UI implies a production release.

The [complete visual baseline and repair record](docs/reports/world-connection/O_FULL_VISUAL_BASELINE_2026_10_03.md)
binds every country/role/screen to retained evidence. Pages run `37026163647`
successfully published the 203-file map directory; six actual HTTP readbacks
matched the fixed deployment bytes, including three original map samples.
This does not claim remote hash verification of all 203 files or economic activation.
Main-site policy run `37031019041` ended with `SNAPSHOT_POLICY_PUBLICATION_EVIDENCE_INVALID`;
the database commit/rollback state is unknown. Its temporary release lock was
retired. A separately authorized current-state readback confirmed the exact veto
policies and ledger22; it does not rewrite that historical UNKNOWN result.
After a fresh permission preflight, the single snapshot publish run `37038527126`
stopped at key selection before any Storage call or Edge deployment. The subsequent
single metadata-only run `37042407081` observed two current selector candidates
(one modern service-role secret and one legacy service-role key), without selecting
or using a key. This does not establish the historical failure's cause or key validity.
Its diagnostic lock was retired. Main-site #90 corrected admission; its separately
authorized publish `37044748085` stopped at the first bucket read, with zero writes.
The #91 single diagnostic `37128962923` observed HTTP400/NoSuchBucket; this does
not prove absence, credential usability or the historical failure cause. The #92
strict bucket-only compatibility fix passed independent review and CI, then
merged as `fc5c328965403cbbbf9b77a3639559cc7bb619df`.
The new single release `37130549747` succeeded: all 34 fixed JSON objects were
publicly byte-verified, the new reader was deployed, and GET/OPTIONS/CORS passed.
The release lock was retired. The receipt does not count newly created objects
separately, so this is not a claim that 34 new object POSTs occurred.
Complete API readback and Pages connection remain pending; no LOGIN, World/Core,
Worker, command execution or Gate approval follows from this source release.

## Official 70-country data selection (2026-09-28)

The project owner selected the complete, immutable 70-country balanced package
as the official World V2 **source-data baseline**. The single machine-readable
selection record is [`status/world-data-selection.json`](status/world-data-selection.json):
it pins all 87 source artifacts (including their checksum manifest), 70 country
records, total population 14,712,146,434, and the separate 203-file map asset
manifest by SHA-256. Run `node scripts/verify-world-data-selection.mjs` to
verify the selection against the bytes on this checkout. Earlier map-locked
country numbers are not the selected economic baseline.

The selected data retains its field meanings. Proposed contracts, permits,
team assignments and 350 legacy development options are not executed facts or
operating facilities. Three current atlas snapshots differ from the frozen
balanced inputs; display assets do not silently replace the selected numerical
geography. The source package's historical candidate labels remain unchanged
for provenance. This selection does not itself create a World ID, commit an
OpeningSeed, start a Worker, write to Supabase, or change Gate status.

## Owner-selected page UI

The sole selected page UI is the Season 1 immersive experience at
`apps/world-web/public/season1-immersive/`. The World V2 Pages home route
now mounts the reviewed root atlas with links into the selected country pages.
The exact owner handoff and source-archive hash
are pinned in [`status/ui-selection.json`](status/ui-selection.json); the
published runtime files are checked against the delivered manifest by
`pnpm test:authoritative-ui`. The older React page remains at `legacy.html`
for reference. No original EconMind main-site files are changed.

The selected immersive country pages and their atlas bind their opening numbers to the
selected 70-country package: 14,712,146,434 people, 1,374 facility records,
and 240 geological deposits. `pnpm test:authoritative-ui` checks the generated
country files against that pinned package. The original UI archive's older
14,714,012,813-person preview remains only as historical source provenance.
See [the numerical binding report](docs/reports/ui/OFFICIAL_OPENING_DATA_BINDING_2026_09_29.md)
for field meanings and coverage. The page remains non-authoritative: static
opening displays and local planning coexist with an opt-in source-data drawer.
The approved read-only source reader is configured and the fixed October 6
HOME/source evidence above supersedes the earlier disconnected-drawer status;
the official opening inputs are not a committed World State, and login,
authoritative commands, settlement, live prices and receipts are not connected.
Settled country-scoped views retain their selected source, not the older North
Harbour sample ledger. A transient local prototype journey observed during
country loading remains a bounded UI timing limitation, not a live World clock
or accepted country economic state.

The root explorer now lazily loads hash/byte-bound country files from the same
selected balanced package. Dynamic numbers and the complete 1,374-facility
directory no longer use the illustrative geographic-scenario statistics.
The 986 facilities without source map anchors remain in the directory without
invented positions. Existing geometry and baked artwork remain historical
display assets, not numerical authority. Source details preserve exact decimal
tokens, units, time-basis uncertainty and field provenance; failures show a
disconnected state and read-only retry, not old-number fallback.

Six-role HUD and local-preview inputs expose source inspection. A verified
source match, when the approved read-only API is configured, is still not live
World State. Shared visual styling is adapted from fixed main-site files without
changing that product; the original UI archive remains immutable and publication
verification permits only the exact reviewed stylesheet integration.

## Historical code integration (2026-09-27)

This is the retained September 27 snapshot, not today's schema count or
connection status. Use the October 2 delivery report above for subsequent evidence.

The reviewed main-site release chain has now published the isolated `world_v2`
schema to the shared Supabase project: 17 exact migration records and 21 tables,
verified by release run `36310359277` and live read-back. The existing 114 public
tables and protected legacy catalog fingerprint are unchanged; browser roles
have no World schema usage or table write grants. No World data was seeded.
The optional `/v1/season1/my-team` API is also integrated, default-off, using
the existing Season 1 RPC. Real upstream rejection checks passed; a valid
signed-in roster read and UI/session/TLS deployment remain unverified. See
[database release and connection evidence](docs/reports/gate-b/SUPABASE_SCHEMA_PREFLIGHT_2026_09_27.md).
This does not activate economic execution or approve Gate B.

Independently reviewed and integrated: browser session-liveness fix, immutable
Buyer Finance approval references, native approval reader, durable staged
command intake with the Worker lock-order fix, and local staged HTTP
registration/signature/reference/enqueue/read. The staged HTTP candidate
`19dbc3a` passed native PostgreSQL plus HTTP 19/19; its test composition uses a
test SQL adapter and reaches QUEUED, not economic execution or FINAL.

At this historical checkpoint the functional gap was a reviewed server-side bridge from durable
approval/Command authority to branded Core contexts, followed by real Reserve
candidate/queue execution. Existing UI/maps, engines and opening/lineage
modules are reusable, but default fixture UI, full World initialization/NPC,
forecast-model wiring and deployment remain separate work. No original-site
or production database change, product release or Gate B approval is implied.
See [the live code-completion record](docs/exec-plans/CODE_COMPLETION_2026_09_27.md).

## Earlier capability baseline (2026-09-24)

The following dated baseline is retained for context; later slice evidence
above supersedes its older local-integration and test-coverage statements.

The repository has more than a foundation scaffold. `packages/core` contains
deterministic economic, command, ledger, replay, and preparation modules;
`apps/world-worker` contains authoritative-execution infrastructure;
`apps/world-api` contains command/query integration modules; and
`apps/world-web` contains a map, six-Office UI, authorized-client and forecast
preparation. Recent V27 provenance, calibration-closure and NPC-intent modules
are **non-production preparation**, not a generated 70-country World. A
manifest checker now lists missing 70-country source and parameter coverage
without inventing values or authorizing initialization.
A reviewed, inert V27→V28 shared-Core input composition is integrated; it
cannot initialize a World or select an Orchestrator.
V29 now has a source-to-evidence gap baseline and a strict candidate-bound
evidence-claim helper (all 139 requirements default to `MISSING`) plus an
inert source-to-parameter-to-event traceability helper; V30 has a deterministic,
non-network load-plan/latency-summary helper for 50/100/420 virtual sessions.
V29 also has a test-only two-country 600/1000-day exact-ledger/replay harness
and a disposable-PGlite driver for one real Worker goods-delivery commit/retry
with a fixed-sequence durable replay check. A second test now commits two
different deliveries in sequence and checks each exact inventory/financial
posting and idempotent retry;
V30's injected runner is bounded and has no built-in service target.
V30 also has a caller-reported recovery measurement helper that cannot prove
an actual backup restore, plus PGlite-only authorization negative tests that
do not prove PostgreSQL RLS.
These preparations are not a real 70-country World long run, measured load
test, security acceptance or V29/V30 gate pass; see [`docs/reports/V29.1/PREPARATION_GAP_AUDIT.md`](docs/reports/V29.1/PREPARATION_GAP_AUDIT.md)
and [`docs/reports/V30.1/IMPLEMENTATION.md`](docs/reports/V30.1/IMPLEMENTATION.md).

At this September 24 baseline, the runnable API exposed health/readiness only.
That description is superseded by the merged opt-in source routes above.
The then-default web prototype was `LOCAL_FIXTURE`; an authorized local read required
an explicit trusted-host opt-in and is not mounted by the default entrypoint.
An optional local-only final-receipt lookup and web command/UNKNOWN-receipt
loop are now integrated as unactivated preparations; the web lookup port is
also merged but still requires a real trusted-host transport and live E2E.
A separate development-only audit host renders `NOT CONNECTED` without a
trusted injection and is excluded from the production web build.
This historical evidence did not prove an end-to-end authorized browser
command/receipt flow, live forecast model, production database rollout or
product release. Later schema/source-readback evidence is recorded above;
it does not establish the remaining runtime claims.

**Gate B is PENDING.** A narrow cleanup-decoding fix now passes the disposable
PostgreSQL fault runner, V09/V10 recovery suites and official `pnpm check`
on the same frozen code candidate (`ca5b056`, Actions run `35950584759`).
The previous main-candidate check failed in a V00.2 shutdown-test timing
race; a test-only fixture removed that race without dropping its repeated-
signal assertions. This is code/CI evidence, not dedicated staging evidence.
The later merged-main code SHA `21d43ae` passed official `pnpm check`,
disposable V09/V10 PostgreSQL evidence, and a separate native PostgreSQL 16
synthetic-role/RLS negative run; these do not close the remaining gate items.
Dedicated non-production staging/TLS,
deployment-role/JWT-backed RLS evidence beyond synthetic disposable PG16
negatives, two-country/two-Office browser E2E, and
final independent Gate B review remain open. See
[`docs/reports/gate-b/CURRENT_GATE_B_STATUS.md`](docs/reports/gate-b/CURRENT_GATE_B_STATUS.md)
for exact runs, scope, and the next evidence route. No green local test or
merged preparation module is Gate B approval.

`status/progress.json` is the formal governance ledger and still lists V09
onward as `PLANNED`; it has not been silently promoted to match merged
preparation code. PR75 reconciled the descriptive ADR-18 blocker wording with
the already-approved isolation record; historical required-gate identity and
PENDING status remain. PR79 aligned the stale test expectation and strengthened
the isolation-only/unapproved-economic-decision assertions (11/11 focused and
14/14 read-only governance checks). Neither change promotes runtime readiness.
At the retained September checkpoint the V28 single-World candidate remained
outside main while the older two-orchestrator V28.1/ADR-14 contract was being
reconciled.

## Frozen toolchain

- Node.js 24.20.0
- pnpm 12.3.4
- TypeScript 6.0.3
- Vite 8.2.2
- React 19.2.8
- Vitest 5.0.0
- ESLint 10.10.0
- Prettier 3.9.6

Use the exact Node and pnpm versions above. Installation fails closed when the
active versions differ.

## Workspace responsibilities

- `apps/world-web`: non-authoritative browser UI and derived local state.
- `apps/world-api`: authentication, command, and query boundary; its current
  process entrypoint is not the complete integration route.
- `apps/world-worker`: authoritative execution host, never imported by web.
- `packages/core`: deterministic domain logic without React, browser APIs,
  Supabase SDKs, or arbitrary persistence writes.
- `packages/testkit`: shared test support. Other shared packages are added only
  when a concrete implementation needs them; repository ownership boundaries
  still apply.

## Commands

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test:v09:postgres
pnpm test:v10.4:postgres
```

The PostgreSQL commands require an explicitly confirmed disposable local/CI
database. The manual `Gate B disposable diagnostic` and V30 disposable restore
GitHub Actions workflows use short-lived PostgreSQL services and record their
exact checkout SHAs; neither replaces dedicated staging or authorizes Gate B.

Use `pnpm supabase:safe -- status` for the repository-approved Supabase status
check. Never run development migrations or resets against the shared
production Supabase project. See `docs/runbooks/ENVIRONMENT_SAFETY.md` and
`AGENTS.md` before integration work.
