# Independent review for V09.1 · EconMind World Season 1

## Review identity and scope

- **Reviewed branch and commit:** `main@f267a970118f9c398fcf4efcab2c2368827b8888`（PR #211 合并点）。审查日期：2026-12-04（北京时间）。
- **Reviewer independent from implementation:** 由未参与本轮被审实现的审查者分别复核 PostgreSQL 证据与准入原件，汇总时独立重读归档与固定源码。本文不替代项目指定的正式独审人签署、所有者批准或发布授权。
- **Requirements and ADRs reviewed:** [V09.1 验证计划](../../exec-plans/V09.1.md)、[ADR-17](../../architecture/decisions/ADR-17.md)、[现行 ADR-18](../../architecture/decisions/ADR-18.md)、[R2 门槛记录](../../../status/progress.json)。计划第 28 行的 ADR-18 未批准描述是历史状态；现行 ADR 已批准隔离方案，但不批准生产验证、切流或写入。V09.1 仍为 `PLANNED`、`next_step_ready=false`。
- **Files and evidence inspected:** PostgreSQL 工作流、租约/事务/角色合约、一次性 CI 原始制品、OS 生产登记只读原始制品、开局包校验链和冻结缺项清单。项目本轮仅有现有生产实例；审查未连接生产数据库、未新增实例、未改变任何生产授权或开赛状态。

地图和经济运行分开判断。[#211 静态地图部署](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/47253220952) 成功；复查经济 staging 就绪端点仍为 HTTP 503 / `HOLD`，数据库未连接，时钟与权威命令未启用。地图部署既不更新经济 Worker，也不产生 `ADMITTED`。

## Findings

### F1 · BLOCKER · ADR-18 的托管环境证据未满足

- **Location:** 现行 ADR-18 § Exact approved resolution / Exact implementation boundary；V09.1 § Test architecture；[Gate B 矩阵](../gate-b/V09_V10_HARD_PROPERTY_MATRIX.md)。
- **Reproduction:** 重读 ADR；按 SHA-256 验证一次性 CI 的原始制品和生产登记只读回执，逐项对照。只读查验现有证据，不在生产模拟故障。
- **Expected:** 一次性真实 PostgreSQL 用于确定性事务测试；最终并发、故障恢复和实际授权证据来自已获准、与生产隔离的托管测试面，并绑定精确代码、迁移和实际角色。生产只读证据另列。
- **Actual:** [一次性 CI](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/46819019126) 的 `gate_b_dedicated_staging` 和 `transport_tls_staging_equivalence` 均为 `NOT_RUN`。[生产只读](https://github.com/samuelq800/econmind-os/actions/runs/47251321952) 只是目录比对。当前只有一个生产实例，批准的托管测试面这一项无法闭合；旧托管连接/TLS 缺口不能被这两份证据覆盖。
- **Required correction:** 保持门槛阻断。若坚持不增加生产实例、不使用现行 ADR 指定的隔离托管环境，交决策负责人批准一份向前决策，明确新的**非生产**证据面和等价标准；不能把生产只读用作行为实验，也不能用审查文档替代该批准。

### F2 · BLOCKER · 代码层行为已有隔离证据，部署拓扑和实配权限定证不足

- **Location:** V09.1 § Planned ownership and behavior / Test architecture；[`world-writer-lease-postgres.test.ts`](../../../tests/world-core/world-writer-lease-postgres.test.ts)、[`v09-atomic-recovery-postgres.test.ts`](../../../tests/world-core/v09-atomic-recovery-postgres.test.ts)、[`v09-disposable-postgres-evidence.mjs`](../../../scripts/v09-disposable-postgres-evidence.mjs)。
- **Expected / actual / required correction:** 按下表逐项复核。同一 World 要同时验证租约持有者、fence 和 WorldVersion；租约用墙钟，不能改变 SimTime 或经济重放顺序。

| 要求 | 一次性 PostgreSQL 实证 | 生产只读回执的覆盖 | 仍缺证据 |
|---|---|---|---|
| 逻辑单写者 | `PASS`：独立连接竞争只保留一个有效持有者；活跃持有者续租不换 fence，竞争者拒绝，接管递增。补充续租报告 4/4，不代表托管部署。 | `INSUFFICIENT_EVIDENCE`：没有运行中的租约或 Worker 观察。 | 实际部署拓扑中只有已登记 Worker 能取得/续租；独立 Worker 与实配连接池竞争、断连重连和接管后依然至多一名有效作者；不同 World 互不干扰，并核对墙钟与 SimTime 边界。 |
| 旧写者拒绝 | `PASS`：数据库事务内拒绝过期/换主后的旧 fence，阻止 fence 重置复活；当前持有者用旧 WorldVersion 也单独被拒，授权失效另有隔离测试。 | `INSUFFICIENT_EVIDENCE`：14 个角色的限定目录回读不是旧写者提交拒绝。 | 用最终绑定的 Worker 身份/连接确认切换后旧进程在事务边界不能提交，含旧版本/撤权反例及无经济副作用；不在生产制造这些状态。 |
| 事务恢复 | `PASS`：真实断连的提交前回滚与提交成功但确认丢失；同一作业另有经济回执恢复 3/3，包含重启后读取持久结果、不重复经济提交。V10.4 的 Reserve / Ship / Deliver 五个注入位置共 15 个受控进程中止案例通过；另一个被跳过的是专用子入口，不计通过。无部署 workerd+PG 则另证一次唯一 FINAL 与撤权拒绝。 | `NOT_RUN`：登记回读没有提交、故障、回滚或业务回执。 | 采用所批准等价环境的真实连接池/TLS 与运行服务，证明故障点、断线、接管前后的持久回执、事件/库存/账本/发件箱一致性，保留故障日志、退出码与独立读回；补跨重启/接管的确定性重放证据。 |
| 权限隔离 | `PASS`（限定）：合成 owner、reader、worker 的正反角色用例；`world_head`、`world_writer_lease` 的 FORCE RLS、对象权限和边界按一次性环境验证。 | `PASS`（仅限定登记目录）：精确登记基线；17 关系、14 受限角色；限定 4 个登记函数对 anon/authenticated/service_role 的有效执行授权为零，安装者直接 INHERIT/SET 为零，release 角色可登记。 | 实配 Web/API/Worker/运维角色与绑定端点的实际身份读回，传递继承/SET 权限、PUBLIC、对象所有权/绕过 RLS、全部相关表/函数及跨 World 的有效权限正反证据。不得从登记权限外推已部署的运行权限。 |

### F3 · BLOCKER · 490 项正式来源仍未闭合；种子及住房回执不是运营授权

- **Location:** [冻结缺项清单](../world-connection/C_OFFICIAL_WORLD_OPENING_GAPS.json)、[原始所有者采用记录](../../governance/owner-inputs/2026-10-07/OWNER_NON_HOST_DECISIONS.original.md)、[`postwar-runtime-read-evidence.ts`](../../../apps/world-worker/src/persistence/postwar-runtime-read-evidence.ts)、[`official-opening-bundle-preflight.ts`](../../../apps/world-worker/src/preparation/official-opening-bundle-preflight.ts)。
- **Reproduction:** 对冻结 JSON 核对 SHA-256 `1254b3c2929e10d3b8a582e032bc22648b04d01236e3098a18a1c39974d46539`；排除单独的 `OPENING_SEED*` 目标后复计每码 70、合计 490。查阅已验证的原父/子谱系与 70 国住房结果；本次没有重跑完整 70 国计算或生产准入发布。
- **Expected:** 每国每一类绑定可认证、已采用的 source-owner 原件，关联准确的 World、国家、适用实体/席位、版本、权属/批准主体和生效、到期或撤销条件，并由目标运行接口独立读回。不能以候选资产、预算数、登录成功或合成材料代替。
- **Actual / required correction:** 本次没有收到能关闭这些条目的新增正式原件。现有机制及每类需要的记录如下，按国家逐项提交，先关闭一套可独立回读的正式来源再扩批。

| 准入缺项（各 70） | 必须取得的正式授权或绑定记录 |
|---|---|
| 队伍与席位 · `TEAM_ASSIGNMENT_DEFERRED` | 具任命权方正式采用的队伍→国家分配，以及已验证个人身份→World/国家/队伍→Office/岗位能力的当前席位授权，含有效期、版本和撤销状态。实际 `current_commit_authorization` 与 `runtime_read_seat` 必须一致；选国/报名记录、管理员、NPC 或测试用户不替代。参见 [席位读回合约](../../../apps/world-worker/src/persistence/runtime-read-binding-store.ts)。 |
| 设施 · `FACILITY_EXECUTION_AUTHORITY_REQUIRED` | 逐设施资产/场址 ID、合法权属与风险承担方、具权运营人及正式运营/投产许可；绑定适用技术/配方、班组、维护经费及实际到位的水、电、材料和物流。既有建筑清单仅是资产采用，不表示 `operatingReady`。 |
| 资源 · `DEPOSIT_RUNTIME_AUTHORITY_REQUIRED` | 对特定矿藏/资源和已开发层级的权属认定，以及授权指定运营者、场址/设施、资源类型、数量/每日限额/期限的开采许可；绑定合规投入与库存、储量对账。地质储量或开发状态不是库存或产量。 |
| 水权 · `WATER_RIGHTS_GRANT_REQUIRED` | 明确权利主体、用途、流域/区域、额度、季节约束、起止 tick 和不可重复占用的正式水权；取用/处理/泵站/网络、质量及实际供水另作证。已有的 [工业首日人员采用](../../governance/owner-inputs/2026-11-13/INDUSTRY_WATER_STAFF_USER_ADOPTION.original.json) 和受限工业供水机制不能代替一般水权或已交付证明。 |
| 电力 · `POWER_ENERGIZATION_REQUIRED` | 发电、并网、储能实体与合法运营权，连接验收、通电证据、实际可用容量及负荷调度/损耗/燃料等计量与供电读回。充电状态换算的 MWh 只证明储量，不证明电网已通电或已交付。 |
| 就业 · `EMPLOYMENT_RUNTIME_BINDING_REQUIRED` | 可追责雇主/法律实体→岗位/设施/地区/技能→实际人员的版本化、无重复绑定，配套工资金额、币种、周期、版本、承付账户及有资金的工资义务。全国就业统计和候选工资区间不代替。 |
| 社会资产 · `SOCIAL_ASSET_EXECUTION_AUTHORITY_REQUIRED` | 分区的设施/服务/资产身份、合法权属和运营授权、真实人员/财政/物料能力；按适用服务绑定教育招生/排队、医疗需求/床位、住房居住权/占用/适居性/租金、福利资格或公共安全人员与队列。70 份住房派生回执不是社会资产运营许可，也不授权统一改写住房所有权。 |

设施、资源、电力和水权的采用范围参照 [物理资产合约](../../../apps/world-worker/src/preparation/official-physical-opening-adoption.ts)；就业和社会资产参照 [劳动与社会资产合约](../../../apps/world-worker/src/preparation/official-labour-social-opening-adoption.ts)。校验链将父种子、住房子种子与 70 份逐国派生回执一起重算、核对谱系并执行 Core 重放，见 [正式住房校验器](../../../apps/world-worker/src/preparation/postwar-beneficial-housing-rent-candidate.ts)。该结果是资料一致性，不是开赛。

**生产 ADMITTED 是另一道独立门槛。** 需满足预检和来源绑定，取得受信所有者对精确 World/seed/指纹、来源、模型/重放等签发的有时限、可撤销发布授权，再由限定身份完成事务并独立只读读回已提交的 `ADMITTED`。签发权与登记执行权分开；凭登记目录、隔离审阅收据或静态地图不得宣告开赛。见 [授权原件校验](../../../apps/world-worker/src/admission/private-opening-admission-authority.ts)及[发布与读回](../../../apps/world-worker/src/admission/official-opening-admission-publication.ts)。

## Validation evidence

| 分类 | 执行/复验与退出结果 |
|---|---|
| `PASS` | GitHub 原始制品复验：下载只读归档、`sha256sum -c` 并只用 `unzip -p` / `jq` 读取 JSON，exit 0。一次性 CI 46819019126 / job 143247786302，固定 **31d1035fbc168a4435eb81c0fcb23973ce311099**、原生 PG 16.16、marked runner 0001–0021。ZIP 15573329846 SHA-256 `6f041a219fb2bd63dcd7799fbdeb4335800458f3dc8b178ff833c39a88b2151f`。CI 的 `pnpm migration:validate`、`pnpm test:v09:disposable-evidence`、`pnpm test:v09:postgres`（3/3）、`pnpm exec vitest run tests/world-core/v09-atomic-recovery-postgres.test.ts`（3/3）、`pnpm test:v10.4:postgres`（34 pass / 1 skip）、授权截止与恢复准备步骤均成功。marked JSON 的 `receipt_recovery=NOT_RUN` 只针对该 runner；经济回执测试是同一 job 独立一步。 |
| `PASS` | 同法核验生产只读 ZIP 15802315724 SHA-256 `99f5f577ee85e750a90463fdece90dfd60e6c9579064f1028994dbc1d6f99bd1`，exit 0。OS **9c2587c588efb1107c6b8131f90134c81c444a34**，登记候选 World **4831f00cb0006141f19d28a1e8b51dd0dbabbefd**，模式 `READBACK_WORLD_V2_NODE_REGISTRATION_ONLY`，结果 `INSTALLED_CATALOG_MATCH`。这是登记目录回执，不是赛季入口行为回执；不将用户另行核验的入口控制归入此制品。 |
| `PASS` | `git diff --exit-code 31d1035f f267a970 --` 比较上列 V09 工作流、run/guard、租约/续租/恢复测试及迁移文件，exit 0；`git diff --name-status d8532ce8 f267a970`，exit 0，确认 #211 改动在地图、品牌发布辅助脚本及其测试范围。指定路径的源码连续性不是在新提交上执行了 CI。 |
| `PASS` | [无部署补证 47252432492](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/47252432492) 固定 **d8532ce8b56f37587dd8adf2b3cf3126e72da1e5**：workerd 构建与 214 项测试通过；隔离 workerd+PG 制品 15802318951 的哈希复验 exit 0，1/1 测试验证合成 JWT/当前席位、唯一命令、结算、FINAL 和撤权拒绝。在最初取证时，此 run 的独立全量作业尚未结束；不把两个作业通过外推到全套或生产。 |
| `PASS` | `sha256sum` 冻结缺项清单并用 `jq` 按 code 分组，仅统计非 `OPENING_SEED*` 目标：七组各 70，exit 0。`curl` 对经济 staging 就绪端点只读 GET：传输 exit 0，应用 HTTP 503、HOLD、未连库。后者是已核对的阻断状态，不是就绪 PASS。 |
| `NOT_RUN` | 本审查没有重新运行 70 国完整住房校验、托管环境破坏性/并发测试、生产准入发布或生产数据写入；没有执行或提交相应上线命令。 |
| `INSUFFICIENT_EVIDENCE` | 没有已批准环境上的实配托管行为原件、完整权限证明、生产 `ADMITTED` 回执或足以替换现行 ADR-18 的正式向前决策。 |

## Gate decision

**BLOCKED。** 一次性 PostgreSQL 已证明限定的单写、拒旧、恢复与角色行为，生产回执证明有限登记目录匹配；这两类证据不能合并为 ADR-18 的托管并发与权限证明。七类正式来源以及生产 `ADMITTED` 都未闭合。保持 V09.1 和正式开赛门槛不变。本文只记录独审结果，不签发授权，不修改控制台账。

## Next action

1. 让环境决策负责人处理「仅现有生产实例」和现行 ADR-18 验证面的冲突；在前向决策前只补离线、一次性及非变更型证据，不降低门槛。
2. 让各来源责任人按上表提交可认证的逐国授权/绑定原件。复审时先验证一条完整来源到正式读回，再批量推广；不以合成材料填缺。
3. 固定同一审查版本和证据索引，补实际托管隔离验证、有效授权矩阵及确定性结果；生产准入走独立签发、受限执行与提交后回读。两条门槛都闭合之前不推进正式赛季。
