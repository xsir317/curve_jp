# 阶段 0 内容

| 内容 | 当前产出 |
|---|---|
| 五十音 | 平假名、片假名各 71 项，含 46 个基本字、20 个浊音和 5 个半浊音。每项记录读音、字源或加符号的说明、行分组和中文提示。71 项平假名均有合成音频。[假名数据](../content/kana.json) |
| 平假名辨音 | 清浊音、长短音和促音各 5 组。每组可播放任一选项，共用同声线。91 份 MP3 覆盖平假名单字及每组两侧。[题组](../content/kana-discrimination.json) · [音频来源](../content/audio/kana/NOTICE.md) |
| N5 词汇骨架 | 674 个参考词形及其读音和级别。[词表](../content/n5-vocabulary-skeleton.json) · [来源和许可](../content/n5-vocabulary-NOTICE.md) |
| N5 语法骨架 | 81 条参考句型，现有 20 个教学用法已关联，61 条参考句型待展开为样例。[句型](../content/n5-grammar-skeleton.json) · [来源和许可](../content/n5-grammar-NOTICE.md) |
| N5 词汇样例 | 50 个词形、51 个义项，包括「聞く」的“听”和“询问”。[知识点](../content/n5-words.json) · [例句](../content/n5-word-materials.json) · [讲解](../content/n5-word-explanations.json) |
| N5 语法样例 | 20 个用法，包含助词「に」「で」「と」的不同用法、礼貌体和疑问句。[知识点](../content/n5-grammar.json) · [例句](../content/n5-grammar-materials.json) · [讲解](../content/n5-grammar-explanations.json) |

词汇骨架按词形汇总。进入教学样例时，按义项分配知识点 ID，例如 `w.聞く.1`、`w.聞く.2`。样例中「私」使用日常读法「わたし」，「ご飯」保留常见写法，「パン」的读音字段统一写成平假名，「日本語」是为入门教学补充的。读音和写法参考日本国际交流基金教材。[《いろどり》入门词表](https://www.irodori.jpf.go.jp/assets/data/wordlist_X.pdf)

假名 `reading` 记录发音用罗马字。`を`、`ぢ`、`づ` 的读音分别记作 `o`、`ji`、`zu`，中文提示另列常用键入方式 `wo`、`di`、`du`。同音字的听辨题需要词语或字形线索。拗音、促音和长音随例词讲解。[日本文部科学省假名表](https://www.nihongo-ews.mext.go.jp/contents_files/download/?cfid=106&content_id=421) · [北海道博物馆平假名字源表](https://www.hm.pref.hokkaido.lg.jp/wp-content/uploads/2025/01/hiragana-kanji-ichiran.pdf) · [《日本大百科全书》假名条目](https://kotobank.jp/word/%E4%BB%AE%E5%90%8D-45691)

辨音题的两个 `kana` 值供展示，`text` 供合成引擎选择读法。实际播放哪一侧决定正确选项。代表题组有「か／が」「おばさん／おばあさん」「さか／さっか」。[东京都教育委员会日语教学手册](https://www.spt.metro.tokyo.lg.jp/kyoiku/static/dbook/japanese/pageindices/index63.html) · [国际交流基金特殊拍研究](https://www.jpf.go.jp/j/project/japanese/teach/tsushin/research/031.html)

## 例句与验证

- 已编写 83 条日语例句和 71 份中文讲解。例句配假名、译文和人工知识点标注。词汇与语法可以引用同一句；编号可因合并而不连续。语法按入门用途选取，粒度按用法拆分。[东京外国语大学格助词](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/053.html) · [副助词](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/095.html) · [礼貌体](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/091.html) · [《いろどり》入门第 18 课](https://www.irodori.jpf.go.jp/assets/data/starter/pdf/X_L18.pdf)
- [本地内容检查](development.md#安装与校验)验证 JSON 结构、重复标识和跨文件引用。例句均处于 `draft`，待日语复核、分词校验及配音。
- 平假名与辨音题的合成音素已逐项与目标假名核对，MP3 已验证可读取。音质、音调和对立是否清楚仍需抽听，微信内置浏览器的播放验证记录在看板 0.9。片假名配音及 N5 语法骨架的合并与拆分留待后续内容阶段。
