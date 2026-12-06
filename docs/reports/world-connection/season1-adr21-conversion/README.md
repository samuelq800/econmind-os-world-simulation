# Season 1 开局生产文件转换

本目录交付 [490 条仿真开局文件](review-package/season1-production-simulation.jsonl) 与[转换清单](review-package/conversion-manifest.json)，供 Season 1 正式发布评审。数据按原有国号及分类排序，Rhea 的 7 条仍位于最后。每条带有 #220 原文件行号、该行 SHA-256（不含行尾）和新版 ADR-21 转换依据。原有模型值、提案状态、`null` 和 490 条历史「待补」均原样保留。 [新版 ADR-21](../../../architecture/decisions/ADR-21.md) · [#220 冻结输入](../season1-opening-data-490/)

制包时核对原开局包的父种子、子种子、登记清单、70 国回执及九张源表。转换复用 #220 制包器，逐字节比对其结果，再校验每国七类、必填字段、国别及区域归属、设施和许可提案关联、就业合计，并输出 490 个唯一键。既有官方 image loader 回执用于原种子和 70 国回执的校验。PR CI 单独重放本次转换，校验生成文件和清单与提交内容逐字节一致。 [官方 loader 回执](https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/47340285850/job/145066060662)

从本目录运行，使用 Python 3.11 或更新版本。

```sh
python3 -B convert.py review-package --verify
python3 -B -m unittest -v
```

具备原开局输入的审查者可同时复核原包。在末尾加入 `--original-package <解包根目录>`，根目录须含 `parent/` 与 `child/`。首次生成新的评审件时，使用尚不存在的输出目录并省略 `--verify`，制包器会记录实际 UTC 转换时间。校验失败以非零状态返回结构化错误代码及位置。

## 正式导入所需的发布证据

现有 Worker 生产发布组合接收经签发并绑定固定 `OfficialOpeningBundleLoader` 来源的 canonical `OpeningSeed`。该入口消费已存在的选定种子并发布 admission。`opening_seed` 表每个 World 仅接受一份 H0 canonical payload；本次新增的 490 条是 ADR-21 仿真生产文件。当前没有核实相同来源绑定的 490 条写入与独立逐项读回。OS 的 `supabase-production` 审评环境当前存在，正式只读安装仍是评审模板；之前的登记目录作业只涵盖登记 schema。 [Worker 发布入口](../../../../apps/world-worker/src/admission/official-opening-server-publication-composition.ts) · [OpeningSeed SQL](../../../../database/migrations/artifacts/0016_world_v2_opening_seed.sql) · [OS 评审模板](https://github.com/samuelq800/econmind-os/blob/3c0ef0f1a394341bd94568466c4649674fd2c0ca/docs/templates/install-world-v2-season1-scoped-readback.yml) · [登记目录作业](https://github.com/samuelq800/econmind-os/actions/runs/47516953835)

实际发布需要一个受保护的导入入口与独立读回身份，以及一份绑定真实项目、登记节点、H0、发布提交、转换清单及输出摘要的精确发布清单。受信发布记录须绑定同一清单和决定、期限及回滚引用。完成后须用独立身份逐条核对 490 键和内容。当前实际导入与独立读回栏为空。
