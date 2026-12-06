# N2、N1 开发文字内容包

开发验收版 r1 采用 N2、N1 各八个已审定稿模块。课程、知识点、例句、短文和题目从仓库稿件重建，SQLite 记录带有源文件行号和外审回执。候选册供逐册盘点，新增教学稿在外审定稿后进入后续版本。 [N2 盘点](../../docs/content-staging/n2/coverage-review.md) · [N1 盘点](../../docs/content-staging/n1/coverage-review.md) · [r1 清单](manifest-development-r1.json)

开发验收版 r2 收录 N2 词汇第 01–03 册定稿，N2 合计 33 课、517 张卡、428 题，N1 仍使用 24 课、459 张卡、411 题的原版本。三册稿本和差异复审回执的校验摘要在入库登记中保存。 [r2 清单](manifest-development-r2.json) · [增补入库登记](../../docs/content-staging/n2/supplements/approved.json)

开发验收版 r3 收录已审的 N2 词汇第 04–09 册和汉字第 01 册。N2 合计 54 课、663 张卡、513 题。N1 使用 24 课、459 张卡、411 题的同一课程版本。七册的定稿与回执摘要均已登记。 [r3 清单](manifest-development-r3.json) · [增补入库登记](../../docs/content-staging/n2/supplements/approved.json)

开发验收版 r4 追加已审的 N2 汉字第 02 册。N2 合计 57 课、681 张卡、525 题，N1 合计 24 课、459 张卡、411 题。 [r4 清单](manifest-development-r4.json) · [第 02 册外审](../../docs/reviews/2026-12-06-n2-kanji-02-review.md)

开发验收版 r5 追加已审 N1 词汇第 01–04 册。N1 合计 36 课、543 张卡、467 题，N2 沿用 r4 课程版本。 [r5 清单](manifest-development-r5.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [01–04 册差异复审](../../docs/reviews/2026-12-06-n1-vocab-01-04-recheck.md)

开发验收版 r6 追加已审 N1 词汇第 05–08 册。N1 合计 48 课、627 张卡、519 题，N2 沿用 r4 课程版本。重建历史验收包使用该版本对应的 Git 提交和当时的增补登记。 [r6 清单](manifest-development-r6.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [05–08 册差异复审](../../docs/reviews/2026-12-06-n1-vocab-05-08-recheck.md)

开发验收版 r7 追加已审 N1 词汇第 09–12 册。N1 合计 60 课、711 张卡、567 题，N2 沿用 r4 课程版本。四册登记绑定差异复审回执与统一册首版本后的稿本。 [r7 清单](manifest-development-r7.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [09–12 册差异复审](../../docs/reviews/2026-12-06-n1-vocab-09-12-recheck.md)

开发验收版 r8 追加已审 N1 词汇第 13–16 册。N1 合计 72 课、795 张卡、615 题，N2 沿用 r4 课程版本。四册登记绑定差异复审回执及 v0.2 稿。 [r8 清单](manifest-development-r8.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [13–16 册差异复审](../../docs/reviews/2026-12-06-n1-vocab-13-16-recheck.md)

开发验收版 r9 追加已审 N1 汉字第 01–02 册。N1 合计 78 课、831 张卡、639 题，N2 沿用 r4 课程版本。 [r9 清单](manifest-development-r9.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [汉字 01–02 册差异复审](../../docs/reviews/2026-12-06-n1-kanji-01-02-recheck.md)

开发验收版 r10 追加已审 N1 汉字第 03–07 册的 15 课、90 个认读目标和 60 道题。N1 合计 93 课、921 张卡、699 题，N2 沿用 r4 课程版本，共 57 课、681 张卡、525 题。 [r10 清单](manifest-development-r10.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [03–04 册差异复审](../../docs/reviews/2026-12-06-n1-kanji-03-04-recheck.md) · [05–07 册差异复审](../../docs/reviews/2026-12-06-n1-kanji-05-07-recheck.md)

重建使用 Linux Node.js 24.22.1、N3 r5 正式文字包、N4 已审课表和仓库的 N5 词汇源稿。N4 课表文件的 SHA-256 为 `39b26a314d9f61e073e8218245462b2416688d80d19ffbd72863ecf26dcf10ce`。重建后比较生成的批次、课程版本、记录数和 SQLite SHA-256。 [N3 r5 清单](../n3/manifest-r5.json) · [N4 材料恢复](../README.md#重建-n4-素材暂存包) · [构建、挂载及验收](../../docs/development.md#n2-和-n1-文字课程本地验收)

来源参考 OpenJLPT 0.3.0 固定快照，署名 OpenJLPT 贡献者、Jonathan Waller 和 EDRDG。Curve 对来源索引做了教学分核、中文讲解和课次编排，练习及材料由项目编写。派生索引随附 CC BY-SA 4.0 许可和来源记录。 [来源版本与许可](../../docs/content-staging/n2-n1-review.md#来源版本与许可) · [上游署名](https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/NOTICE.md) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
