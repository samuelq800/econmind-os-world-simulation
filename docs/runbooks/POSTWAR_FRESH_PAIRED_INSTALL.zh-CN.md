# 双仓固定版本的全新隔离安装

此入口用于空数据库的安装与功能验收，不是生产部署或性能验收。
EconMind 使用已有迁移和运行入口；不要为安装再维护另一份 SQL 顺序，
也不要从 H9/H10 或历史经济数据库恢复后称为新装。

## 固定输入与唯一安装路径

World 和 companion 都先本地提交、保持工作树干净，记录两个完整 SHA。
正式计划来自 companion 的
`scripts/world-v2-postwar-installation-plan.mjs`：

- `loadPostwarFreshInstallationPlan` 从指定 World SHA 校验原始文件、依赖与最终函数契约。
- `installPostwarFreshDatabase` 只接受空的隔离 PostgreSQL 数据库，执行同一计划，逐步记录已提交收据。失败或结果未知立即停止，不自动重放。
- 默认安装 23 项 baseline 和 91 项适用 proposal；两项 Clock proposal 不进入该路径。离线源读取 policy 默认排除。
- 新世界离线源准入需要该 policy 时，可显式设置 `includeOfflineSourcePolicy: true`，总数为 92 proposals。调用前必须存在无登录、无超级权限、无 BYPASSRLS、无建库/建角色/复制权限的 `world_v2_postwar_offline_seed_reader` 组。这是本次隔离环境的安装条件，不是扩权生产读者。

新增目录中的六项 SQL 使用 World 原件，不改变原件内容。
其中 `postwar-budget-frame-state-hash-once` 必须在 paged-current 后、
后续 mixed-industry/pending-programme/Social 修补前执行。
后续正式语义覆盖必须保留，不能把该历史提案追加到末尾而覆盖 Social 行为。
发布整组 current 页、国家组 current 页、席位读者和混合页 dispatch 的
依赖均由同一计划决定，不在启动时补临时 SQL。

## 原生 schema 验收

使用仓库固定 Node `24.20.0`、pnpm `12.3.4`，先安装冻结依赖并构建 Core/Worker/API。
Docker 必须已有固定 PostgreSQL 16.15 镜像（本入口不会拉取镜像），
并可创建独占的无网络容器及 Unix socket。
两个 SHA 和 companion 路径由调用者填写，不使用旧验收的默认值。

```bash
export ECONMIND_FORMAL_FRESH_INSTALL_NATIVE=1
export ECONMIND_FORMAL_INSTALL_WORLD_SHA="$(git rev-parse HEAD)"
export ECONMIND_FORMAL_INSTALL_COMPANION_ROOT=/absolute/path/to/companion
export ECONMIND_FORMAL_INSTALL_COMPANION_SHA="$(git -C "$ECONMIND_FORMAL_INSTALL_COMPANION_ROOT" rev-parse HEAD)"
export ECONMIND_FORMAL_INSTALL_EVIDENCE_DIR=/workspace/.cloud-setup/evidence/fresh-schema-new-run
pnpm exec vitest run tests/world-core/postwar-formal-fresh-install-native.test.ts --maxWorkers=1
```

证据目录必须为新目录。`formal-install.json` 保存每步原件哈希与提交收据，
并逐一核对最终函数的 owner、SECURITY DEFINER、search_path、PUBLIC/显式执行 ACL。
`contract-checks.json` 记录空业务状态、canonical JSON 与 Core 一致性、普通匿名角色拒绝。
`native-cluster.json` 记录关闭结果；测试结束停止容器但保留卷与证据，便于调查。
这里的最小 `storage.objects`/角色前置是本地 provider SQL 夹具，不代表真实
Supabase Auth、Storage、Realtime、邮件或 cron 服务已经接通。

## 与正式运行验收的衔接

`tests/support/formal-fresh-install-native.ts` 提供
`installFormalSchemaIntoOwnedDatabase`，供新世界 initializer 使用同一正式计划。
它不读取旧库、不生成开局、不观察 Clock、不执行经济命令。
调用者只在它成功后使用不可变原件和已采用规则初始化新的隔离业务状态。
所有可变请求、身份和操作记录只属于新测试库，不能导入旧 FINAL 或历史请求。

schema 测试通过不代表 Node/BOOK/Social/Finance/FX/browser 已通过。
同一对 SHA 的运行验收必须另行记录启动、受限角色、BOOK、Social 页面刷新、
Finance/FX 和冷启动结果，以及失败与未运行项。不得将容量旧失败改写为通过；
本轮不包含容量测量、性能优化、生产发布或治理 gate 自批。

业务验收复用已有 registered Node 测试的正式新装模式（需先完成上面的 schema 验收）：

```bash
export ECONMIND_FORMAL_FRESH_INSTALL_NATIVE=1
export ECONMIND_FORMAL_FRESH_INSTALL=1
export ECONMIND_FRESH_REGISTERED_NODE_NATIVE=1
export ECONMIND_REGISTERED_FINAL_NODE_NATIVE=1
export ECONMIND_FRESH_C10_PREFIX=1
export ECONMIND_FORMAL_COMPANION_ROOT=/absolute/path/to/companion
export ECONMIND_REGISTERED_FINAL_CANDIDATE_SHA="$(git rev-parse HEAD)"
export ECONMIND_REGISTERED_FINAL_COMPANION_SHA="$(git -C "$ECONMIND_FORMAL_COMPANION_ROOT" rev-parse HEAD)"
export ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR=/workspace/.cloud-setup/evidence/fn23-new-run
export ECONMIND_FRESH_SOURCE_MANIFEST=/absolute/path/to/immutable-source/manifest.json
pnpm exec vitest run tests/world-core/postwar-fresh-registered-node-native.test.ts --maxWorkers=1
```

来源 manifest 是不可变原件与既有规则的哈希绑定，不是旧数据库检查点。
正式模式禁止 `ECONMIND_FRESH_COMPLETED_H0` 和既有 reference marker。
新库从零命令开始；业务验收生成新的请求 ID，不能重新消费旧请求。
C10 此入口仅执行 RUN/BOOK/SHIP，Clock 保持零，不把尚未发生的 WORK/PAY/DELIVER
当成已验证。Social 必须完成真实创建与页面 F5；若真实岗位已满，MATCH 应明确记录为
无岗位条件下未运行，不制造岗位来通过测试。

### 在新隔离库完成 Social 与 C10

在上述正式新装业务命令前设置同一轮唯一的 `ECONMIND_FRESH_BUSINESS_RUN_ID`
（用 `node -p 'crypto.randomUUID()'` 生成）。本模式通过岗位发布命令为一个有资金
支持的测试岗位招聘，检查地区、技能、求职状态与服务容量，要求 PLAN、MATCH
真实提交并从浏览器刷新读回。生成的 SQL 安装收据、原请求、回执和当前数据库
标识都保存在本轮证据目录。保留该目录，直到两个业务结果完成对账。

C10 在首阶段为本轮新工单完成 RUN、BOOK 和 SHIP。首阶段正常退出且数据库已封存后，
保持同一组 SHA 和 run ID，使用另一个新证据目录运行一次有限的结算验收：

```bash
export ECONMIND_RESUME_CHECKPOINT="$ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR"
export ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR=/workspace/.cloud-setup/evidence/fresh-c10-settlement-new-run
export ECONMIND_FRESH_C10_COMPLETION=1
export ECONMIND_RETAINED_C10_FINITE_OBSERVATION_NATIVE=1
export ECONMIND_RESUMED_REGISTERED_NODE_NATIVE=1
pnpm exec vitest run tests/world-core/postwar-retained-c10-finite-clock-native.test.ts --maxWorkers=1
```

第二阶段仅从这个 run ID 对应的新库复制出隔离结算库，在其中观测一次真实时间。
核对 WORK 的劳动分配、PAY 的币种及借贷双方、DELIVER 的数量及库存归属，
并通过受限席位刷新读回。若进程中止，先按本轮库的工单 ID 和回执核实提交状态，
保留原现场及观测记录。

### WORK 已提交、PAY 未受理时的隔离接续

在本轮新装业务库的已封存副本上，先比对原请求、工作回执、工资订单登记、一次有限计时观测和安装收据。仅在检查点中已有 WORK FINAL、唯一工资订单、PAY 未入队，且没有 PAY 或 DELIVER 回执时使用此入口。由该测试集群的所有者启动对应容器，保留原模板的禁止连接状态。沿用本轮的业务编号、配套仓库路径及版本，设置最终 World SHA、工作完成时的检查点目录与全新的证据输出目录。

```bash
ECONMIND_FRESH_C10_PAY_RESUME=1 \
ECONMIND_RESUMED_REGISTERED_NODE_NATIVE=1 \
ECONMIND_REGISTERED_FINAL_NODE_NATIVE=1 \
pnpm exec vitest run tests/world-core/postwar-fresh-c10-pay-resume-native.test.ts --maxWorkers=1
```

入口读取 `ECONMIND_FRESH_BUSINESS_RUN_ID`、`ECONMIND_FORMAL_COMPANION_ROOT`、`ECONMIND_REGISTERED_FINAL_COMPANION_SHA`、`ECONMIND_REGISTERED_FINAL_CANDIDATE_SHA`、`ECONMIND_RESUME_CHECKPOINT` 和 `ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR`。它逐项比较候选与原安装 SQL 的顺序和摘要，在新克隆中恢复原计时记录及工作回执，随后用已登记工资订单进行支付、交付和对账。`worked-c10-resume.json` 记录前后版本、账本、冷启动和页面刷新结果。测试退出时封存克隆并停止该测试容器。

### 交付已提交后的页面复核

如果已取得 PAY、DELIVER 回执且库存已转入可用，使用本轮已封存的交付检查点。沿用同一业务编号、双仓版本变量、配套目录和浏览器配置，设置新的证据目录及指向该检查点的 `ECONMIND_RESUME_CHECKPOINT`。在该隔离集群就绪后执行：

```bash
ECONMIND_FRESH_BUSINESS_READBACK_NATIVE=1 \
ECONMIND_RESUMED_REGISTERED_NODE_NATIVE=1 \
ECONMIND_REGISTERED_FINAL_NODE_NATIVE=1 \
pnpm exec vitest run tests/world-core/postwar-fresh-business-readback-native.test.ts --maxWorkers=1
```

此入口从交付检查点建立单独副本，按原请求恢复回执，在冷启动的实际服务上刷新 Industry 和 Social 页面，并比较前后账本摘要。它复用原模拟时间。

该读回用例还通过注册发布器对 COUNTRY_02 和 COUNTRY_10 发起一次同版本批量发布，分别从各自席位经 HTTP 读取 Trade 库存页和 Industry 劳动页，核对页面国家、worldVersion 与 eventSequence。编译此原生入口及 WORK 后工资接续入口使用 `pnpm exec tsc -p tests/support/tsconfig.formal-fresh-runtime.json`。没有封存检查点时，默认测试跳过不能作为业务通过。
