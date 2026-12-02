# Season 1 开赛前的 0023、贸易和央行验收

2026-12-02 离线复核。结算工作基线为 [World #205](https://github.com/samuelq800/econmind-os-world-simulation/pull/205) 的 `2045e197e175131fed5efd0c7ff20b596feff882`。V09 命令入口在独立的 [#204](https://github.com/samuelq800/econmind-os-world-simulation/pull/204) 提交 `c76627988644376e06c5e7d4ab348ddb06c61650`。两提交的 manifest、SQL、V09 policy、runner 和锁文件逐字一致。#205 单独检出时缺少 #204 的 `scripts/v09-staging-evidence.mjs`，复验该 CLI 要检出 #204。

| 范围              | 本次核验                                                                                                         | 开赛前余项                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| #204 一次性数据库 | 重新下载已绿 Linux job 的证据，校验 ZIP 和 JSON，结果和标记绑定清理均 PASS                                       | 它执行的 V09 历史前缀截至 0021，专用 staging 仍待批准                 |
| 0023              | 23 份 SQL 及 Git 来源校验通过。在隔离内存数据库测得原函数身份保留、后缀回滚还原、十个新函数的默认 EXECUTE 可见性 | 独立审阅后缀执行器、具体角色权限及目标。专用目标执行次数为零          |
| 贸易              | 命令和恢复的 HTTP 路由、缺运行时拒绝、源角色 DML 边界的定向回归通过                                              | 缺对合成持有人和跨国路线有效的独立签发材料；玩家提交、FINAL、重登未验 |
| 央行              | 命令和恢复的 HTTP 路由、缺运行时拒绝、无独立采纳时真实发布函数拒绝，定向回归通过                                 | 缺合成证券及报价的独立采纳材料；玩家提交、FINAL、重登未验             |

## 已归档的 #204 证据

[V09 全部 jobs](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/46672862920) 已成功。[Disposable PostgreSQL job](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/46672862920/job/142732587390) 的 [artifact 15502560662](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/46672862920/artifacts/15502560662) ZIP SHA-256 为 `de17c62a964f56d2a9f5d08563c695de6a1884e6fd369caa34f74eb5c862fb41`，内含 `v09-disposable-evidence.json`，9076 字节，SHA-256 为 `d8ccb99797fb84b72de4d3c22c253e51c7e156777ffc31ea61fb5a307f109947`。本轮复用了此归档。

## 0023 专用 staging 审阅清单

审阅参考为 [固定 manifest](https://github.com/samuelq800/econmind-os-world-simulation/blob/c76627988644376e06c5e7d4ab348ddb06c61650/database/migrations/manifest.json)，文件 SHA-256 为 `e675bd8bd18ba6c51aeffa674320dba3ac79299b7e12eeef834fe28547f9025e`。下表保留正式发布序号。World-only 预演按 0001–0021、0023 顺序选择，共 22 项；0022 单独验来源，不在 World-only 目标执行。专用 staging 本轮建议审阅**仅执行 0023 的后缀事务**；前缀须有可审验的独立供应记录。下表没有赋予从空专用库重跑全链的权限。

| 序号 | 迁移                                            | SQL SHA-256                                                        |
| ---- | ----------------------------------------------- | ------------------------------------------------------------------ |
| 0001 | `world_v2_namespace`                            | `ad60fc9b95332c65301409f64d05e115816d3928fb3615e8232ddb1b94f536ad` |
| 0002 | `world_v2_command_event_ledger`                 | `92915905a159961ac0f8eb70f509501cf7697519471c1b84f832ef224cf87695` |
| 0003 | `world_v2_command_receipts_outbox`              | `fe8d6b6849b4ceb5a85789fff34bd2ed47cf7d07d662883dd0c345e88ad9255e` |
| 0004 | `world_v2_receipt_event_set_integrity`          | `28bb8ff195d9c09b0cafcab79eb4a28868a1bf0170c7065fc4913a428bc17943` |
| 0005 | `world_v2_writer_lease_fencing`                 | `1559a0a44c82f55005a0209b9b2a64095625c384e39ed0999e1a44e573ba3cb3` |
| 0006 | `world_v2_writer_lease_lineage_guard`           | `8ee4a6b01d2916665fc9793a24bbdb9675afc216a6aaa64ae84e67cb44fa66f8` |
| 0007 | `world_v2_atomic_transition_facts`              | `4f91759a05092b3d9432b3743ad2a4abddb20e5730eb02450ffa96c15d982a61` |
| 0008 | `world_v2_materialization_recovery`             | `f35ccc9273e94766a942d9b50ed87cf2fa32387993be44ee562a4853d400a1bb` |
| 0009 | `world_v2_posting_payload_integrity`            | `88d54a0abccc91e23a1384c5cff4fe2918671169db6e2c67fc9a6440a6cdfa11` |
| 0010 | `world_v2_command_claim_fencing`                | `7131f64afd486e26fe038839448dcb9f5df117a75d7265b453ca55b851fb1447` |
| 0011 | `world_v2_current_commit_authorization`         | `89d7c6c3ae977fa835af6f3aa8d5dea012dee4a77f0ee38a0e7cc434d7373722` |
| 0012 | `world_v2_command_claim_active_lease_guard`     | `01bef128971818338cbb9e54eca010ac24d5585e035b9d1bd17373ab1e0677f9` |
| 0013 | `world_v2_read_projection_boundary`             | `04152db462529835d32e44a4e9399721681f059effd288e25ea57bd69e58f8f9` |
| 0014 | `world_v2_current_negotiation_party_membership` | `0dd166235844de91f3503986e2bacdc8638706994da74a2ea1a190214eadfebc` |
| 0015 | `world_v2_narrow_transfer_approvals`            | `5c3ca3965ad6de94fb3f7164edb04f5209f37f1ab33a10cc9ff70c2146ecb3d0` |
| 0016 | `world_v2_opening_seed`                         | `8a7cde2fa70fdb5f3519d4b1f72732c40f943ecf3b595f995766f4a779546116` |
| 0017 | `world_v2_narrow_transfer_approval_reference`   | `9949281bcccc0d4d2d422a3579a93f39074882607678c6db92e2326814417781` |
| 0018 | `world_v2_country_candidate_intake`             | `77c08b7adee042b26e2ef4938613b19a9ab7cf35f39f0f0085694556314c3643` |
| 0019 | `world_v2_balanced_candidate_status`            | `82f7471ddc42cf0a7c0e884cf806f3e20f8424e0f848667cd633a1f7b0f03ccb` |
| 0020 | `world_v2_official_country_reader`              | `083e06aca86763e4bc32a34347c1a86b26aa910f3c6a191b9393021347211618` |
| 0021 | `world_v2_official_full_data_reader`            | `e5c75c9f731283571680647d0447fd88924bf8a1476f67fe71b7c663ead1f670` |
| 0022 | `world_v2_snapshot_storage_veto`                | `c1ceebbf6265b54c67230d550f438e1b197415c42b3921cc358cf247482b4ef1` |
| 0023 | `world_v2_production_consumption_posting`       | `0e1ec372429164acb94f9b9588beac75fbf984f5a41413af13715e28a4e94a36` |

**接入前。** 保留 [V09 policy](../../scripts/v09-staging-evidence-policy.mjs) 的目标指纹、无 Supabase link、凭据隔离、严格 TLS、无运行环境连接覆盖检查。缺少的是所有者签认的专用且独占非生产项目 ref、确切主机/端口/库名、admin 角色名、`world_v2` 可处置范围、三个专用角色身份（`v09_staging_migration_owner`、`v09_staging_worker`、`v09_staging_reader`）、独占证据路径及由这些字段计算的目标指纹。目标确认和清单独立审批是两项门槛。#204 在无批准文件且无网络凭据的环境运行 `--dry-run` 和 `--execute`，两者均以 1 退出并报 `missing exact owner approval contract config/v09-staging-target.json`，检查发生在连接前。

**前缀及角色来源。** 现有 [runner](../../scripts/v09-staging-evidence-runner.mjs) 的专用模式要求初始 namespace 干净，只接受 20 或 21 项，而且在创建连接前拒绝含 0020/0021 的全局角色 DDL。0020 原文要求两个名字之前不存在，创建两个 NOLOGIN、NOINHERIT、无提升能力的 `world_v2_api_reader` 和 `world_v2_api_login` 并建立成员关系；0021 使用这些原角色。一次性 PGlite/loopback 中的角色创建不能成为专用目标的授权。只审阅未来的后缀执行路径：先取得独立供应的 0001–0021 ledger，逐行核对版本、次序、来源提交、SQL 指纹和角色来源；只读核对角色属性、成员关系、schema/table/function owner、ACL、列授权、RLS 和策略与供应快照一致。验证 0022 Storage 排除及 0023 前置对象。未知角色、ledger、目标或审批即停止。该路径仍待实现或登记，不能通过切换 disposable 模式、删除 SQL 语句或调整 allowlist 数字来上线。

**后缀事务。** 0023 来源为 `4714c1da7af9324741996b94c6da036bf54c39a4`，保存在 `provenance/migration-0023-4714c1da`。在唯一写入者和事务锁下核对缺项或完全相同的既有 ledger 行，再执行候选清单。已有四类库存变动校验函数改名为 `validate_inventory_movement_payload_v1`，须保留 OID、owner 和 ACL。新建十个 invoker 函数、更换一个 CHECK、新建五个唯一索引和两个触发器。对新函数按签名核对 owner、有效 ACL 及受限调用角色。本轮内存实验先撤销历史函数的 PUBLIC 权限，再执行未经修改的 0023；默认权限下 10/10 个新函数具有 PostgreSQL PUBLIC EXECUTE。此前对现有函数执行 REVOKE 不涵盖后来新建的函数。专用执行方案须在同一事务内取得经审阅的有效权限结果，并比较原对象与默认授权；这里的观测没有授予新权限。迁移和对应 ledger 登记必须原子提交。结果不明时只做既定目标的回读。

**回滚和清理。** 本次在内存中回滚整个 0023 事务，逐一比对了前后所有 World 函数（OID、签名、owner、ACL）及目标表索引、约束、触发器（OID、定义），角色名和 OID 一致。已有 staging 清理清单截至 0021。将来审阅时须覆盖上述新增、改名、更换的对象，识别实际 run marker 和预置对象，遇到超出清单的依赖时停止。禁止清理前缀供应方角色、共享对象或其他运行。专用目标发生提交后应依已批准快照/forward-fix 路径处理。已经有经济事实时不能通过删除 schema 反演。现有 [0023 release policy](../../scripts/production-posting-release-policy.mjs) 与 [发布治理说明](../exec-plans/F_0023_RELEASE_CALLER_POLICY_2026_10_08.md) 仍由相应发布方审阅。

**隔离 ACL 候选。** [离线测试](../../tests/foundation/v09-staging-0023-offline.test.mjs) 在 0023 的同一事务内按固定签名收回十个新函数的 PUBLIC EXECUTE。合成 staging 写入角色获得九个库存校验及下游辅助函数的调用权限，回执与融资校验触发器函数保留所有者权限。测试核对读取角色无法直接调用，写入角色可以完成嵌套数量校验，并验证回滚恢复原 ACL。实际 staging 的角色来源、继承、库存写入与触发器行为须按确切供应清单复验并独立审查。

## 合成贸易和央行原件

- **贸易**。现有玩家接口的窄域 GRAIN/GCU 转让要求当前卖方席位、有权且可用的批次、买方 Treasury 支付来源、卖方收款来源，以及完全对应批次、持有人、玩家、买方、商品、数量和有效时段的单一 `OWNER_TRANSFER_MANDATE` 和 `CROSS_BORDER_ROUTE`。结算前再次检查相关批准。已审阅的 [数据库契约](../../database/proposals/postwar-narrow-trade-source.sql) 明确把独立 domain admission 留作外部输入。真实 [当前来源](../../apps/world-worker/src/persistence/postwar-narrow-trade-current-source.ts) 校验原文、hash、有效期及撤销状态；[组件夹具](../../tests/support/postwar-narrow-trade-cutoff-fixture.ts) 直接插入测试批准行。检索到的现有夹具足以验证消费已批准原件的组件，不能代办独立签发。
- **央行**。真实 [OMO 原件发布函数](../../database/proposals/central-bank-omo-custody.sql) 要求绑定同一 World/国家/seed/来源版本的独立 `central_bank_omo_adoption` 和 `central_bank_omo_quote_adoption`。实际债券、持仓、面值币种、结算时点及报价须匹配；银行 GCU 资产和首日估值本身不能充当债券。无独立采纳时测试中的真实发布函数返回 `CB_OMO_INDEPENDENT_SOURCE_ADOPTION_REQUIRED`。[组件夹具](../../tests/world-core/postwar-central-bank-omo-runtime.test.ts) 的成功路径直接写入 TEST_ONLY 的两项采纳。已检查的发布器校核已有签发，当前两仓可用源码中未找到生成这两项独立批准的已授权合成发行入口。

两个岗位都需要签发方提供仅面向合成 world 的原件和对应采纳，或可核实的现有合成签发入口。具备后，须从正常网页登录到指定席位、仅提交一笔新的测试请求、按原命令读回真实终态，退出重登复核同一回执。此次没有产生这两个岗位的浏览器 FINAL。

## 复验

使用锁定 Node 24.20.0 和 pnpm 12.3.4。在能读取 manifest 全部历史来源提交与 provenance tag 的 checkout 中执行。只需本地依赖；PGlite 测试只创建进程内数据库。

```bash
GIT_NO_REPLACE_OBJECTS=1 node scripts/validate-migrations.mjs
node --test tests/foundation/v09-staging-0023-offline.test.mjs
pnpm exec vitest run --maxWorkers=1 \
  tests/world-api/postwar-cb-trade-transport.test.ts \
  tests/world-core/postwar-central-bank-omo-runtime.test.ts \
  tests/world-core/postwar-narrow-trade-current-source.test.ts \
  -t 'opening admission or a copied port|the candidate grants no raw seed|keeps genuine uninstalled|without fallback'
```

实际结果：23 个迁移来源校验通过，零违规；0023 离线事务测试 1/1 通过；两岗定向回归 8 通过，19 项因用例筛选未运行。以上均为该项本地验证。专用目标、正式开赛及两岗浏览器成功路径未执行。
