# N2／N1 分批外审约定

v0.1 · 2026-12-05。先评教学范围、分级和首轮讲法。按需求逐批扩写词卡、汉字读音和场景，定稿后按语义和用法绑定知识点。 [N2 审阅入口](n2/README.md) · [N1 审阅入口](n1/README.md) · [既有制作指南](../content-production-guide.md)

## 来源版本与许可

沿用 N3 采用的 OpenJLPT 0.3.0 固定快照 `0d1d3410bec90bd4098a7c72de820543cb4f707c`。按源文件保留条目标识、表记、主读音和来源级别。工作索引由 Curve 拟定语法归类和中文要点，增加语料筛选及跨级核对，首轮教学例句另行编写。OpenJLPT 是社区整理的范围参考。样题之外的考试权威信息以主办方公开说明为准。 [固定快照](https://github.com/evanclan/OpenJLPT/tree/0d1d3410bec90bd4098a7c72de820543cb4f707c) · [官方说明和样题证据](n2-n1-evidence.md)

| 源文件 | 条目数 | SHA-256 |
| --- | ---: | --- |
| [N2 语法](https://raw.githubusercontent.com/evanclan/OpenJLPT/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/grammar/n2.json) | 123 | `fc7a26fd991b80505480ca64f3fce03014a3f91f921045b9fb14bc63a31f3f95` |
| [N2 词汇](https://raw.githubusercontent.com/evanclan/OpenJLPT/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/vocab/n2.json) | 1,778 | `4c7053d1b61f71ca4004252cafdf89439c65531900e7bab6c53078802acf3c5b` |
| [N2 汉字](https://raw.githubusercontent.com/evanclan/OpenJLPT/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/kanji/n2.json) | 398 | `2e3bd6f9a26d8794aad2dd770b094836bc6c478950202d631e5fb9233e26cc85` |
| [N1 语法](https://raw.githubusercontent.com/evanclan/OpenJLPT/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/grammar/n1.json) | 123 | `b6df1691cf9441f044b18490e25eef02a5c93ad9c0d0d69d62eb889256e6708b` |
| [N1 词汇](https://raw.githubusercontent.com/evanclan/OpenJLPT/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/vocab/n1.json) | 3,070 | `09325eb676ec26044e9019afb5ddd460a394a0d8cb51b0b34d30d03124c131ff` |
| [N1 汉字](https://raw.githubusercontent.com/evanclan/OpenJLPT/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/kanji/n1.json) | 1,345 | `1814dd4fd4b363854fb861f091c2ca408bac01c96dddb6e9b3a5e2566069a79e` |

派生索引沿用 CC BY-SA 4.0，署名 OpenJLPT 贡献者、提供分级和词汇底稿的 Jonathan Waller，以及提供 JMdict 和 KANJIDIC2 的 EDRDG。再分发时随附来源、许可及改动说明。 [上游署名](https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/NOTICE.md) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · [EDRDG 条款](https://www.edrdg.org/edrdg/licence.html)

## 词频与优先级

本轮固定使用 N3 已采用的国立国语研究所语料版本。以 CEJC Ver.2022.09 的短单位会话词表和 BCCWJ1「中納言」Ver.1.1 的短单位书面词表为参照。词形按 NFC 匹配语料的词汇素，读音按 NFKC 转为平假名。同形同读的记录按库合计。PMW 是每百万短单位中的出现次数，表中「—」表示未匹配。复合词切分、异写、语体和同形多义都会影响数值。 [CEJC 说明](https://www2.ninjal.ac.jp/conversation/cejc/cejc-wc.html) · [BCCWJ1 说明](https://clrd.ninjal.ac.jp/bccwj/bcc-chu.html) · [源文件摘要](n3/evidence.md#普通语料如何用于排序)

| 线索 | 外审怎么用 |
| --- | --- |
| 公开样题直接考查或作为正答 | 先核对抽样位置和实际义项，再评估设课优先级。语境出现、干扰项和直接考查分别登记。 |
| 会话 PMW ≥20 或书面 PMW ≥50 | 作为结合实际使用选重点的候选。核对高频是否来自本卡义项，并看能否迁移到多种任务。 |
| 会话 PMW ≤3 且书面 PMW ≤7 | 两库都命中时标「双低候选」。确认适用场景窄、对后续学习依赖弱、公开样本无本次已登记的直接证据后，可降为低优先识别。 |
| 两库均未匹配 | 查词形异写、同义形、读音和分词，保留原始记录，以免漏掉重要词。 |

语料 PMW 反映日语使用频率。公开样题只证明记录到的考查或出现，无法据此估算正式考试出题率。全量索引里的筛选线索用来安排外审顺序，词卡上的优先级还要结合实际义项和课程用途。 [官方样题和跨级复现](n2-n1-evidence.md)

## 首轮看什么

1. **语法。** 先核本级工作索引中有没有合并了不同用法、重复列出同一项或分错模块。再看样稿的接续、助词、语域和主语条件。较旧或书面限定的结构可以先安排识别。
2. **词汇。** 简卡给词形、读音和一个清楚的中文义项。搭配、语体或易混义项需要解释时，再加短语或例句。日汉表记易让学习者猜错时，先写日语在本卡中的意思，再提示容易套入的中文义。
3. **汉字。** 索引用于查漏和标记下级已有字形。按整词核对拟教读音、连浊、促音、送假名和特殊读法。较冷僻读法随实际阅读材料补充。
4. **跨级。** 同形同读仍要核义项。同义项或同一语法用法优先沿用已有知识点。N2 例句适量复现 N3 以下常用词句，N1 可以再使用 N2 已规划的核心材料。例句通常只承担一个新目标，复现以自然和易懂为先。 [跨级复用及编写约定](../content-production-guide.md#n3-及以上例句中的已教词汇和语法)

## 回传格式

每次发一份样稿或一册全量索引。语法样稿按教学号回传，来源索引按来源键回传。词汇按草稿编号或来源 ID 回传，遇到异读同时写明读音。汉字按字形和建议读音定位。结论可填「正确」「有问题」「待讨论」，并保留文件路径和稿本版本。

| 文件及版本 | 教学号或来源 ID | 复核结论 | 建议文本和理由 | 可核对出处 |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |

语法建议注明受影响的接续、例句或语体。词汇建议注明具体义项、搭配或读音。有正式样题依据时记题号和角色。对同一条的中文解释、例句和读法提出改动时，分别写出建议。样稿回收后，先改实质性问题并回审，再按全量索引逐册补正文。
