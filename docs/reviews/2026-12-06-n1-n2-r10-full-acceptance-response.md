# N1、N2 r10 全量外审答复

2026-12-06。回执确认两级验收稿的统计和抽查落点一致，保留 r10 已审课程。文档已补明确切的审核列、题卡编号、跨课投放与归档校验。四道新题已列入差异补审。 [全量外审回执](2026-12-06-n1-n2-r10-full-acceptance-review.md) · [N1 补题稿](../content-staging/n1/full-review-supplement.md) · [N2 补题稿](../content-staging/n2/full-review-supplement.md)

| 回执 | 处理 |
| --- | --- |
| S1 汉字册审核状态 | N1 汉字 01–07 册表头统一为「首轮外审（定稿状态）」与「差异复审（复查项）」。初审原判以相应回执为准，表内首轮列用于标示定稿时的通过状态，复查列只记录逐项复查。重算七册稿本摘要并重建，SQLite 与已验收 r10 逐字节相同。 [登记](../content-staging/n1/supplements/approved.json) |
| S2 N1 样题落点 | 区分单独的词卡、汉字认读卡、联合目标和练习，补录实际被题目引用的卡号。 [样题对账](../content-staging/n1/full-acceptance.md#官方样题的已登记落点) |
| S3 N1 使役与授受 | M07 L02 拟加一道原创四段重组 `N1-M07-Q61`。复用 N4 的使役和授受，请核片段顺序和作用对象。 [N1 补题](../content-staging/n1/full-review-supplement.md) |
| S4 N1 样本词复习 | 「利益」「考慮」沿用 N3 r5 已有的假名输入题，在全级对账标注卡号和题号。 [样题对账](../content-staging/n1/full-acceptance.md#官方样题的已登记落点) |
| S5 N2 连体小句主语「の」 | M08 L03 拟用公告原句「予約が必要な部屋」和同义改写「予約の必要な部屋」配一道断句理解题 `N2-M08-Q48`。反馈说明「予約」与「必要だ」的关系。 [断句理解题](../content-staging/n2/full-review-supplement.md#s5-连体小句主语の) |
| S6 N2 丁重语「〜てまいる」 | M07 L01 拟补同一窗口的后续邮件和阅读辨认题 `N2-M07-Q48`。沿用 N4「参る」及 N3「申す」作为先修。 [丁重语阅读题](../content-staging/n2/full-review-supplement.md#s6-丁重语てまいる) |
| S7 N2 四段重组 | M02 L03 拟加 `N2-M02-Q49`，围绕「以上（は）」练习既定前提和后续义务。保留 M01 既有重组。 [条件与结果重组](../content-staging/n2/full-review-supplement.md#s7-条件与结果的四段重组) |
| N2 样本词 | 保留「容姿」「伴う」「敗れる」现有对照与复用落点。「願望」留在已审样卡，暂缓增加单独读音题。 [样本词处置](../content-staging/n2/full-review-supplement.md#样本词与编入范围) |
| T1 r10 题型与内容库 | 从归档原件验证 N1 601 道选择、47 道文本和 51 道假名输入，以及 N2 433、69 和 23 道。7,126 条审定记录通过 SQLite 完整性及外键检查，压缩与解压两级摘要可直接复算。 [可校验归档](../../content-archive/advanced/README.md#r10-已审内容基线) |
| T2 N1 九道跨课读解 | 逐题核对题稿所引分句、材料课次及 r10 实际题面。九题均在材料最后一课 L03 投放，题面包含所需原文。 [跨课读解对账](../content-staging/n1/full-acceptance.md#跨课读解逐题对账) |

隔离试编确认 N1 为 93 课、921 张卡、700 道题，N2 为 57 课、681 张卡、528 道题。1,228 道题全部实测通过，原课、原卡和原题逐条对比一致，二次导入新增 0 条。四个受影响课次均演练了 r10、候选版、回退和再升级。旧会话、候选题作答、反馈和课次完成记录均可续接。

请在补审回执中注明题号，核对四题的自然度、正答和反馈，句序题同时复核有无可接受的另一种排列。通过后依候选稿的落点编入已审内容，重建并复跑课程。 [回传格式](../content-staging/n2-n1-review.md#回传格式)

## 差异复审结案

复审通过，四道题的题面、目标、正答和反馈按审定原文并入原课次。每条题目记录保存本次补审回执。 [差异复审回执](2026-12-06-n1-n2-r10-supplement-review.md) · [r11 清单](../../content-archive/advanced/manifest-r11.json)

| 复审建议 | 处理 |
| --- | --- |
| S1 汉字册审核口径 | N1 汉字 01–07 册的册首说明两列口径并加首轮回执链接。原教学行及行号保留，更新七册稿本摘要，重核 23 条审定登记。 [分册登记](../content-staging/n1/supplements/approved.json) |
| S2 N1 Q61 假名和译文 | 补足两句完整日文、假名和译文。 [N1 定稿](../content-staging/n1/full-review-supplement.md#m07-l02-四段重组) |
| S3 N2 主语「の」 | 教参例句改用「日当たりのいい部屋」，同时说明「日当たりがいい部屋」和「部屋の日当たり」的关系。 [N2 定稿](../content-staging/n2/full-review-supplement.md#s5-连体小句主语の) |
| T1 使役与授受依据 | 确认为国立国语研究所资料第 78 页、纸本第 72 页的 6.2.1，另附可直接查阅的基金教材。 [国立国语研究所资料](https://repository.ninjal.ac.jp/record/1862/files/kk_nkss_022.pdf#page=78) · [国际交流基金教材](https://www.kyozai.jpf.go.jp/kyozai/material/BMA00097/ja/render.do) |
| T2 丁重语依据 | 换为文化厅《敬語の指針》第 2 章丁重语及第 3 章问 13 两处原文。 [第 2 章](https://www.bunka.go.jp/seisaku/bunkashingikai/kokugo/hokoku/pdf/93927001_09.pdf#page=31) · [第 3 章问 13](https://www.bunka.go.jp/seisaku/bunkashingikai/kokugo/hokoku/pdf/93927001_09.pdf#page=41) |

r11 写入 7,130 条审定记录，重导新增 0 条。原 7,124 条逐项记录与 r10 一致，两条课程汇总分别追加审定题目。归档解包的 SHA-256、SQLite 完整性和外键均通过。150 课、1,228 道题全量判分通过，学员库副本通过升级、回退及再升级验收。 [r11 归档与校验](../../content-archive/advanced/README.md#r11-正式文字包)
