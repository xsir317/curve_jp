# N5 上下文汉字读音来源与许可

[汉字读音稿](kanji.json)覆盖现有 N5 参考词、已建教学词及起步课补充目标中带汉字的 515 个词形和读音组合。以语境中的字或字组和读音去重，得到 539 项。每项列出原始词形、完整假名和可用的教学 ID。熟字训或无法可靠拆分的连续字组整体保留，例如「今日（きょう）」「明日（あした）」「二十歳（はたち）」。每次词内读音的切分可回拼为词表指定的完整读音，给「々」保留实际出现的记号。 [词汇骨架来源](../../../../content/n5-vocabulary-NOTICE.md)

`on`、`kun` 来自 KANJIDIC2 的单一匹配，含取词干的训读。`contextual` 表示音变、词干形式或有多种可解释的读法来源，按具体词核对。`whole-word` 的范围可能是完整词，也可能是词中的多字片段。后续词汇配音可复用整词录音，学习时使用已呈现的词作练习语境。单字联想在读法规则明确并核对后才可关联到别的词。 [日本文化厅常用汉字表](https://www.bunka.go.jp/kokugo_nihongo/sisaku/joho/joho/kijun/naikaku/kanji/)

## 固定来源

- 词形与完整读法沿用项目 N5 骨架及教学词。对齐来源是 Doublevil 与贡献者的 JmdictFurigana `2.3.1+2026-11-25`，压缩附件 `JmdictFurigana.json.tar.gz` 的 SHA-256 为 `7fd41fba23b37e1d1bb6faca4b754ea38a3904b6b4084656e62d58193df7c2c0`。此工具依据 EDRDG 的 JMdict、KANJIDIC2 识别词内读音，发布代码采用 MIT。 [固定发布版本](https://github.com/Doublevil/JmdictFurigana/releases/tag/2.3.1+2026-11-25) · [MIT 许可](https://github.com/Doublevil/JmdictFurigana/blob/8ab9472/LICENSE)
- 音训分类核对 EDRDG KANJIDIC2，XML 数据日期 2026-12-01，压缩文件的 SHA-256 为 `7f30ebde0d0708f9f970495dcd41051e994c36b3c6debc55c7c4727db9bd332a`。只采用日语读音字段，按词形和实际读音重新排布。 [KANJIDIC2 项目说明](https://www.edrdg.org/kanjidic/kanjd2index_legacy.html) · [原始数据](https://www.edrdg.org/pub/Nihongo/)

`kanji.json` 的派生读音数据按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供。分发保留 EDRDG、Doublevil 和项目词表的署名，以及筛选、合并和重新分类的改动说明。 [EDRDG 词典许可](https://www.edrdg.org/edrdg/licence.html)
