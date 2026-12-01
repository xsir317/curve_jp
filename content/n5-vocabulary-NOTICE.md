# N5 词汇骨架来源与许可

[词汇骨架](n5-vocabulary-skeleton.json)基于固定快照整理 674 个 N5 参考词形。逐条提取词形、读音和级别，统一 Unicode NFC，按词形汇总并去重读音。中文释义、来源例句、词性、词频和上游内部 ID 未摘录。级别沿用 Jonathan Waller 的民间分级，经 OpenJLPT 核对词形和读音。现行 JLPT 自 2010 年改制以来未公布官方分级词汇表。见 [JLPT 官方常见问题](https://www.jlpt.jp/faq/)。

## 固定快照

- OpenJLPT 0.3.0，提交 `0d1d3410bec90bd4098a7c72de820543cb4f707c`。[N5 原始 JSON](https://raw.githubusercontent.com/evanclan/OpenJLPT/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/vocab/n5.json) · [版本元数据](https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/meta.json)
- 原始 JSON 的 SHA-256 为 `cbb221c9a3a92108fcd02fb088d9afacc70bc8c96570d5730425de0a49dad5f3`。
- 2026-12-01 项目复核将 7 个词形改为教学主写法，并为「何、一月、毎月、毎年、昨夜、私」补记读法。以后从快照更新时需同时核对这些本地修订。 [复核记录](../docs/content-review.md#第二轮复核结果)

## 署名及使用条款

这份派生词汇骨架按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供。许可允许商业使用，公开分发时须保留署名、注明改动并以相同或兼容许可发布派生词汇数据。

词汇数据来源为 OpenJLPT 贡献者和 [Jonathan Waller 的 JLPT Resources](https://www.tanos.co.uk/jlpt/)。词形及读音经 Electronic Dictionary Research and Development Group（EDRDG）的 [JMdict 日英词典数据](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project)校对。OpenJLPT 的完整数据还使用了 EDRDG 的 KANJIDIC2 和 Tatoeba，来源例句未随骨架分发。见 [OpenJLPT 上游署名](https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/NOTICE.md)及 [EDRDG 许可与数据更新条款](https://www.edrdg.org/edrdg/licence.html)。

更新词表时，从新固定快照重新提取相同字段，核对级别、词形、读音和引用，再同步更新版本、校验值和署名。发布页面或安装包时，在可访问的来源页保留本文署名。

## 其他分级参考

- 旧 JLPT 四级的认定基准列出约 800 词，适用于旧试卷体系。本骨架采信 OpenJLPT 社区分级快照。[日本国际交流基金的旧制基准](https://www.jpf.go.jp/j/publish/japanese/euro/pdf/03.pdf)
- J.TEST 官方提供 E～G 级词汇大纲，目前未找到适用于该词表的公开商用再分发许可，骨架未收录其数据。[J.TEST 官方大纲](https://j-test.jp/syllabus)
