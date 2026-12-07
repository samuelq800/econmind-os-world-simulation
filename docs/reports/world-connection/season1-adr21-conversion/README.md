# Season 1 开局生产文件转换

本目录交付 [490 条仿真开局文件](review-package/season1-production-simulation.jsonl) 与[转换清单](review-package/conversion-manifest.json)，供 Season 1 正式发布评审。数据按原有国号及分类排序，Rhea 的 7 条仍位于最后。每条带有 #220 原文件行号、该行 SHA-256（不含行尾）和新版 ADR-21 转换依据。原有模型值、提案状态、`null` 和 490 条历史「待补」均原样保留。 [新版 ADR-21](../../../architecture/decisions/ADR-21.md) · [#220 冻结输入](../season1-opening-data-490/)

制包时核对原开局包的父种子、子种子、登记清单、70 国回执及九张源表。转换复用 #220 制包器，逐字节比对其结果，再校验每国七类、必填字段、国别及区域归属、设施和许可提案关联、就业合计，并输出 490 个唯一键。既有官方 image loader 回执用于原种子和 70 国回执的校验。PR CI 单独重放本次转换，校验生成文件和清单与提交内容逐字节一致。 [官方 loader 回执](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/47340285850/job/145066060662)

从本目录运行，使用 Python 3.11 或更新版本。

```sh
python3 -B convert.py review-package --verify
python3 -B -m unittest -v
```

具备原开局输入的审查者可同时复核原包。在末尾加入 `--original-package <解包根目录>`，根目录须含 `parent/` 与 `child/`。首次生成新的评审件时，使用尚不存在的输出目录并省略 `--verify`，制包器会记录实际 UTC 转换时间。校验失败以非零状态返回结构化错误代码及位置。

## 导入与独立读回接线

私有 Worker 发布组合提供 `importSeason1Simulation(reference)` 和 `readSeason1Simulation()`。导入把经校验的 JSONL 整包作为同一 H0 `OpeningSeed` 的不可变仿真来源，校验所存 canonical payload 的原指纹后写入一行。相同签发重试返回 `ALREADY_IMPORTED`，其他签发冲突。独立角色在只读快照中对库内内容逐行计算 490 个键及摘要并与评审包比对。该 World 的正式准入检查必须读到这份来源，同时继续校验原准入许可。 [Worker 入口](../../../../apps/world-worker/src/admission/official-opening-server-publication-composition.ts) · [数据库提案](../../../../database/proposals/season1-opening-simulation-source.sql)

| 仿真类别           | H0 来源中的含义                                      |
| ------------------ | ---------------------------------------------------- |
| 国家分配与席位     | 国家及模拟主体，玩家任命继续待补                     |
| 设施与公共服务资产 | 模拟产能、供给与公共服务基线，保留运营和产权提案状态 |
| 矿藏、水权、电网   | 模拟储量、分配和供需值，保留各自许可与接入未落实字段 |
| 就业与工资         | 模拟岗位和就业数量，工资与合同字段仍为空             |

现有 canonical `OpeningSeed`、已批准的库存与金融谱系保持其原有含义。仿真来源没有写入经营许可、席位、运行命令、结算和赛钟的接口。

## 正式发布验收

生产接线仍待现行受保护发布流程审查和安装。需要核实实际项目、登记节点、TLS 会话和目标库指纹，以及该库中同指纹的未准入 H0。目标库指纹由 PostgreSQL 主库经网络连接返回的系统标识、数据库名和数据库 OID 计算。受保护执行端和独立只读身份必须按正式发布分别登记，SQL 提案不创建登录，也不预授予它们执行权限。

发布人应将 `season1-simulation-release-v1` 的 canonical JSON 清单绑定真实项目、节点、目标库指纹、发布提交及构建、原种子、转换和数据摘要、执行者、读者和回滚引用。该授权应以 `IMPORT_SEASON1_SIMULATION_SOURCE_ONLY` 为目的，由受信身份验签后通过既有发布登记员链写入许可记录，记录清单摘要、身份及期限。独立读回应核对完整 490 键和当前 H0。提交回执不确定时先独立读回，由原发布流程核定结果。 [OS 受保护安装模板](https://github.com/samuelq800/econmind-os/blob/3c0ef0f1a394341bd94568466c4649674fd2c0ca/docs/templates/install-world-v2-season1-scoped-readback.yml)
