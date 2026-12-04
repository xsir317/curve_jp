# 学习内容

| 内容 | 当前产出 |
|---|---|
| 五十音 | 平假名、片假名各 71 项，含 46 个基本字、20 个浊音和 5 个半浊音。每项记录读音、字源或加符号的说明、行分组和中文提示。平片假名共用 71 份单音。[假名数据](../content/kana.json) |
| 平假名辨音 | 清浊音、长短音和促音各 5 组。每组可播放任一选项，共用同声线。91 份 MP3 覆盖平假名单字及每组两侧。[题组](../content/kana-discrimination.json) · [音频来源](../content/audio/kana/NOTICE.md) |
| N5 键盘输入 | 「あ」和促音学习卡穿插小假名的键入示例，普通答题框旁可展开查看。 [小假名输入](#小假名输入) |
| N5 词汇骨架 | 674 个参考词形及其读音和级别。[词表](../content/n5-vocabulary-skeleton.json) · [来源和许可](../content/n5-vocabulary-NOTICE.md) |
| N5 语法骨架 | 81 条参考句型，现有 20 个教学用法已关联，61 条参考句型待展开为样例。[句型](../content/n5-grammar-skeleton.json) · [来源和许可](../content/n5-grammar-NOTICE.md) |
| N5 词汇样例 | 50 个词形、51 个义项，包括「聞く」的“听”和“询问”。[知识点](../content/n5-words.json) · [例句](../content/n5-word-materials.json) · [讲解](../content/n5-word-explanations.json) |
| N5 语法样例 | 20 个用法，包含助词「に」「で」「と」的不同用法、礼貌体和疑问句。[知识点](../content/n5-grammar.json) · [例句](../content/n5-grammar-materials.json) · [讲解](../content/n5-grammar-explanations.json) |
| N5 概念 | 首批 10 个概念、22 个原创例句，已核对 54 个现有内容引用。草稿供语言复核及后续课程接入。[概念清单](n5-concepts.md) |
| M2 起步期课程 | 25 节核心课，覆盖 150 个目标词形。每课含固定对话、听写和句型替换。[起步期固定课程](#起步期固定课程) |

## N5 内容盘点

| 范围 | 数量与接入条件 |
| --- | --- |
| r3 邀请试用基线 | 142 项假名和 15 组辨音，25 节核心起步课，163 个词汇义项、39 个语法用法、98 条带录音的已审语料和 1 份起步手册补充阅读。学习入口随已通过的阶段开放。 |
| 批次已审文字 | 1,390 条，包括 686 个词汇义项、86 个语法用法、539 项汉字读音、18 张概念卡、31 节续编起步课、12 份综合听读和 18 条数量与时间语料。该口径包含复用的既有词汇及语法 ID。 |
| 本批已审录音 | 876 份 MP3 对应 882 个素材编号。665 段逐段通过，211 段为双模型一致且经人工抽检确认的常规录音。 |
| 起步课可接入范围 | 第 4 至第 34 课的所需录音已齐。第 4 至第 25 课作为本批核心课程接入，配合前三课覆盖 150 个核心目标词形。第 26 至第 34 课为选修延伸。 |
| 综合听读可接入范围 | 12 份已审文字与录音及 36 道听后自查题均已入库。复核后已补齐 16 条待定前置映射，按学员已有证据逐份开放。[增量表](reviews/n5/fixed-listening-linking.md) |
| r7 邀请试用目录 | 699 个词汇义项、89 个语法用法和 539 项汉字读音均可排入 N5 日课。18 张概念卡和 18 条数量与时间例句随相关知识点开放。[日课接入](#n5-日课接入) · [上线记录](operations.md#2026-12-03-n5-全量日课上线) |

接入顺序和验收项见[工作看板](kanban.md#进行中)。

词汇骨架按词形汇总。进入教学样例时，按义项分配知识点 ID，例如 `w.聞く.1`、`w.聞く.2`。样例中「私」使用日常读法「わたし」，「ご飯」保留常见写法，「パン」的读音字段统一写成平假名，「日本語」是为入门教学补充的。读音和写法参考日本国际交流基金教材。[《いろどり》入门词表](https://www.irodori.jpf.go.jp/assets/data/wordlist_X.pdf)

词汇骨架可记录同一日语词形的不同读法。升为教学义项时，区分「一月（ひとつき）」的时长和「一月（いちがつ）」的月份，以及「何を」中的「なに」和「何ですか」中的「なん」。「私」先教「わたし」，正式场合的「わたくし」保留作补充。新补入骨架的五种读法「なに、いちがつ、まいつき、まいとし、さくや」待编入听力内容时各自配音。现有 MP3 仍对应索引中的指定读音。 [《いろどり》入门第 12 课日期表](https://www.irodori.jpf.go.jp/assets/data/starter/pdf/X_L12.pdf#page=3) · [小学馆《大辞泉》每月](https://kotobank.jp/word/%E6%AF%8E%E6%9C%88-632931) · [小学馆《大辞泉》每年](https://kotobank.jp/word/%E6%AF%8E%E5%B9%B4-633011)

中日同形对照也收录有明确联系的共享词干。例如「飲む」可以从「饮」想到喝水。「聞く」的听和询问按义项处理。起步课小结显示本课目标词中有辨析提示的近义、异义词。 [词汇样例](../content/n5-words.json) · [《いろどり》初级词表](https://www.irodori.jpf.go.jp/assets/data/wordlist_Y.pdf#page=6) · [《いろどり》初中级第 16 课](https://www.irodori.jpf.go.jp/assets/data/pre-intermediate/pdf/ZZ_L16.pdf#page=28)

假名 `reading` 记录发音用罗马字。`を`、`ぢ`、`づ` 的读音分别记作 `o`、`ji`、`zu`，中文提示另列常用键入方式 `wo`、`di`、`du`。同音字的听辨题需要词语或字形线索。拗音和长音随例词讲解。 [日本文部科学省假名表](https://www.nihongo-ews.mext.go.jp/contents_files/download/?cfid=106&content_id=421) · [北海道博物馆平假名字源表](https://www.hm.pref.hokkaido.lg.jp/wp-content/uploads/2025/01/hiragana-kanji-ichiran.pdf) · [《日本大百科全书》假名条目](https://kotobank.jp/word/%E4%BB%AE%E5%90%8D-45691)

辨音题的两个 `kana` 值供展示，`text` 供合成引擎选择读法。实际播放哪一侧决定正确选项。若同一词在词表采用不同写法，可用 `vocabularyForm` 指定确认过的词形，试听清单按词形和读音关联两种用途。将词汇排入新学时，同一义项只使用一个知识点，辨音材料和书写别名引用同一义项。代表题组有「か／が」「おばさん／おばあさん」「さか／さっか」。[东京都教育委员会日语教学手册](https://www.spt.metro.tokyo.lg.jp/kyoiku/static/dbook/japanese/pageindices/index63.html) · [国际交流基金特殊拍研究](https://www.jpf.go.jp/j/project/japanese/teach/tsushin/research/031.html)

## 促音

平假名阶段将促音作为独立知识点 `c.促音`。学习者先分别试听含促音和不含促音的两个词，看假名、拍数及词义，再从同一组词中选出所听到的一个。例如「坂（さ・か）」是坡道，有两拍。「作家（さ・っ・か）」有三拍，小「っ」处用下一拍的 k 口形留一拍。后面是さ行时，延长的是下一拍开头的摩擦声。片假名写作小「ッ」。选五组已复核辨音中的可用词对，直接复用词对各自的录音。 [东京外国语大学《促音》](https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/02-01-01.php) · [现有词对与音频](../content/kana-discrimination.json)

促音讲解和触发条件来自[概念目录](../content/kana-concepts.json)，词义来自辨音词对数据。助词读音、例词和例句引用来自[假名读音说明](../content/kana-particle-notes.json)。这些内容随目录校验，修改后可通过 `npm run content:check` 检查引用。

## 小假名输入

用日语输入法的罗马字布局，切到平假名输入。片假名模式用相同键序可输入小「ァ」「ッ」等。也可以用英文键盘在 Curve 的答题框键入，下方会预览平假名。表中的 `l` 是小写 L。

| 想输入 | 键入 | 示例 |
| --- | --- | --- |
| 小元音「ぁ／ぃ／ぅ／ぇ／ぉ」 | 元音前加 `x` 或 `l` | `a` → あ，`xa` 或 `la` → ぁ |
| 小「っ」 | `xtu` 或 `ltu` | 直接输入一个小「っ」 |
| 单词里的小「っ」 | 常见情况下双写后面的辅音键 | `sakka` → さっか，`gakkou` → がっこう |
| 小「ゃ／ゅ／ょ」 | `xya`、`xyu`、`xyo`，或把开头的 `x` 换成 `l` | `xya` → ゃ。正常拼写拗音时，`kya` → きゃ |

学习「あ」时对照 `a` 和 `xa`，学习促音时跟着词对看 `sakka` 的键入方式。普通认读、听写和起步课答题框可以展开输入提示。手机布局的设置见实测文档。 [ATOK 按键表](https://www.atok.com/other/support/howtouse/mac/shortcut_mac.pdf#page=1) · [Google Mozc 转写表](https://github.com/google/mozc/blob/master/src/data/preedit/romanji-hiragana.tsv#L170-L269) · [手机实测](mobile-verification.md#日文输入法)

## 五十音图

独立查阅页位于 `/kana`，按清音、浊音、半浊音和拨音展示 71 组假名。每格对照平假名、片假名、各自的字源和罗马字读音，两种写法共用对应的 MP3。学习、复习、查阅和历史兼容地址使用同一套试听定稿。「打印 A4」将整张表排在一页横向纸面上。[假名数据](../content/kana.json) · [音频来源](../content/audio/kana/NOTICE.md)

## 例句与验证

起步对话与词卡主例句通常以「です・ます」结尾。一开始说明这套示范的语体，第一次学习普通体时并列「学校に行きます／学校に行く」，说明词典通常列普通形，亲近的人之间也常用普通体。同一段对话沿用符合说话关系的语体。未学结构若容易从场景理解，可以作为补充认识。题目所要求的结构须已讲过。 [东京外国语大学《文体》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/courses/c01/lesson24/step1/explanation/089.html)

词条按义项合并。已核准的同义读法放在同一卡，注明主读法与语体差别，孤立读音题接受所有已列读法的假名或罗马字。对于「一月」这类同形异义词，读音题用义项提示消歧。句子根据语境列出可接受的读法，听写按录音判定。例如「家（いえ）」可指房屋或住处，「うち」在「うちに来ませんか」里指自己家，「うちの会社」指自己所属的公司，「内（うち）」也可表示内部。避免把表记相同的形式当成各场合都可互换。 [《いろどり》入门第 7 课](https://www.irodori.jpf.go.jp/assets/data/starter/pdf/X_L07.pdf#page=10) · [《大辞泉》内](https://kotobank.jp/word/%E5%86%85-440222)

[人工复核与试听清单](content-review.md)列出待审条数、试听时长、优先范围和手机实机检查。

- N5 词汇与语法样例中，已编写 83 条日语例句和 71 份中文讲解。例句配假名、译文和人工知识点标注。词汇与语法可以引用同一句，编号可因合并而不连续。语法按入门用途选取，粒度按用法拆分。[东京外国语大学格助词](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/053.html) · [副助词](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/095.html) · [礼貌体](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/091.html) · [《いろどり》入门第 18 课](https://www.irodori.jpf.go.jp/assets/data/starter/pdf/X_L18.pdf)
- [本地内容检查](development.md#安装与校验)验证 JSON 结构、重复标识和跨文件引用。例句已配音并完成首轮分词检查，均保留 `draft` 供上线前复核。
- 首批 Open JTalk 平假名与辨音题的合成音素曾逐项核对。现用 MP3 已试听定稿，平假名和对应片假名共用一段单音。微信内置浏览器的播放验证记录在看板 0.9。[音频复核](content-review.md)

### 音频听感记录

2026-11-30 试用反馈指出，单独播放「あ、い、う」时声音过短、听起来机械，难以作为初学者的发音示范。复听时优先核对这三个音和同批单音，保留短音和长音的正常区别，比较自然人声或更自然的合成样本。处理进度见[工作看板](kanban.md)。

#### 本地日语合成实测

- **VOICEVOX Nemo 0.26.0** 已在断外网的本地 CPU 容器通过实测。用 `/audio_query` 和 `/synthesis`，从「女声1・ノーマル」（`10005`）生成 11 段 24 kHz 单声道 WAV，覆盖三个单音、三组辨音和一段起步期问答。默认三个单音的发声跨度按各片段峰值的 5% 粗略测得约 87–120 毫秒，仍需对照试听自然度和清晰度。试听文件保存在本地 `.release/`。[引擎和接口](https://github.com/VOICEVOX/voicevox_nemo_engine) · [使用条款](https://voicevox.hiroshiba.jp/nemo/term/)
- **单音时长对照。** 用同一音色将三个独立元音的 `vowel_length` 分别设为 0.24 秒，按同一方法测得发声跨度约 177–212 毫秒。对照 WAV 按「あ、い、う」顺序排列，每个音先播默认版本再播加长版本。时长调整作为示范音试听，词句和辨音对按自己的发音时值验证。[Nemo 音素时长控制](https://github.com/VOICEVOX/voicevox_nemo_engine/blob/master/engine_manifest.json)
- **AivisSpeech** 可本地运行，是短对话的试听对照候选。引擎采用 LGPL-3.0，音色许可按模型核对。日语音色 TANAKA 标明 ACML 1.0，目前已核对文档和模型许可，待实测。[AivisSpeech 引擎](https://github.com/Aivis-Project/AivisSpeech-Engine) · [TANAKA 模型](https://hub.aivis-project.com/aivm-models/470a41e2-863f-4bf2-8a20-bf7cde0d8f7b)

Nemo 的生成音频按发布方条款署名 `VOICEVOX Nemo`。发音示范重点听单音首尾、假名读音和自然度。词和辨音对使用同一音色及一致的合成设置，检查清浊、长短音和促音差别。整批定稿前用现有 Open JTalk 和候选音色做对照。[Nemo 使用条款](https://voicevox.hiroshiba.jp/nemo/term/)

## 起步期固定课程

[课程清单](../content/starter-lessons.json)按学习顺序排列，每课引用固定对话，标记目标词汇和语法，并从对话中选一句做听写。替换练习引用一条独立短句，中文是提示，平假名读音提供参考答案。逐句[语料](../content/starter-materials.json)保存日文、假名、中文和知识点引用，并关联逐句音频。前三课用 8 条本课语料和 1 条已有 N5 例句，均已开放邀请试用。音频已复核，文本和判分在表格中逐条登记。 [课程流程](ui.md#39-起步期先听) · [文本与作答复核](content-review.md#文本与作答复核) · [东京外国语大学初级语法参考](https://www.coelang.tufs.ac.jp/mt/ja/gmod/courses/c02/)

第 4 至第 25 课已接入邀请试用。随课加入 87 条已审短句和 6 个独立词汇录音绑定，按挂载教学 SQLite 中的素材 ID 查找定稿 MP3。学员完成前三课后可以直接进入第 4 课。完成 25 节核心课后可开始片假名。[续编课复核](content-staging/n5/full/documents/curriculum.md) · [独立内容发布](release.md#独立内容发布)

第 26 至第 34 课已开放选修，复用 36 条已审短句及 3 个独立词汇录音绑定。全部核心课完成后可以主动开始选修，选修有自己的课次进度。新增 11 道以已审对话为基础的语法接续题，作答记录独立语法证据并计入已开放句型进度。[N5 概念](n5-concepts.md)

`content:check` 验证引用、课程顺序和起步期的假名限制。目标知识点须出现在本课对话中，替换练习使用前面或本课对话已出现的词汇和语法。加入这批文字稿后，`content:segment` 共检查 91 条，271 处人工词汇标注均找到候选。课程语法的使用条件与训练时可接受的答案仍需教学复核。

听写和替换题接受与课程答案一致的汉字正写、假名和罗马字键入。日文输入法转换了一部分词时，读法能从该句确定的正确汉字与假名混写也可通过。续编课的替换题采用已审提示。存在多种答案时，判分接受已审的等价写法和读法。结果页显示参考答案。 [作答流程](ui.md#39-起步期先听)

下一批先整理数量、日期和钟点，包含两组候选起步课对话和 12 句独立练习。原句、完整平假名和同形异读的用法均已列入批次，待人工复核。[数量、日期与时间复核表](reviews/n5/starter-quantities-dates/README.md)

## N5 批量配音

2026-12-01 使用 CosyVoice-v2 的日语女声 `loongtomoka_v2` 一次生成固定音频。现有内容包含 91 份假名和辨音音频、678 个词形与读音组合及 91 条例句和起步期句子，共 860 份新 MP3。语法使用完成的日文例句展示读音，61 条尚待展开的参考句型后续按新增例句配音。[假名音频来源](../content/audio/kana/NOTICE.md) · [N5 词汇索引](../content/audio/n5/vocabulary.json) · [N5 音频来源](../content/audio/n5/NOTICE.md)

首批例句用日文原文合成，已按试听结果替换易误读的录音。初学「は」「へ」时可分别听单音及「私は学生です。」「友達と学校へ行きます。」两个例句。独立词汇按词形和读音存放，例句按稳定语料 ID 存放。课程复用例句时使用同一个音频文件。

独立词汇统一使用词汇索引的假名 `reading` 合成。新例句保留原文、完整假名注音和中文，按整句朗读。数字、日期、年龄、计数词、时间词和多音字逐处注明实际读法，例如「一日」表示日历上的第一天时用「ついたち」，表示时长时用「いちにち」。没有假名的项目在送合成前报告素材 ID。试听时也检查全假名输入下的助词发音。

生成[全量试听页](content-review.md#邀请试用批次的可播放素材)时会导出 `.local/audio-review/vocabulary-plan.json`。数字专批可用同一次生成的 `.local/audio-review/number-plan.json`。词汇录音还不存在时，可运行 `docker compose run --rm -T tools node tools/build-audio-review.mjs --vocabulary-plan`，直接从词汇索引导出 JSON。重跑放入新的候选目录，复听时比较完整发声、词中停顿及首尾听感。

音频经人工复听后随内容存入 `content/audio/`。固定 MP3 的发布路径见[发布检查](release.md#切换验收与回滚)。

### N5 固定听力试点

挂载 r3 内容包时读取 12 份综合听读的已审正文、假名、译文和音频，并在听后提供 36 道自查题。按复核文本版本与 MP3 指纹绑定，音频接口还校验实际响应文件的指纹。未挂载时，开发环境仍可读取最初两份试点数据。[N5 综合材料复核](content-staging/n5/full/documents/materials.md)

材料逐份校验常规期资格、运行目录中的词义项及语法用法，以及该学员是否已学过。《把包落在了教室》可在完成核心课后预习「教室」「あの」「黒い」，已学的词会跳过。本地当前版本从 SQLite 加载 12 份已审前置映射。旧内容包沿用其兼容映射。[增补映射](../content/n5-fixed-listening-prerequisites-reviewed.json) · [增量复核表](reviews/n5/fixed-listening-linking.md)

## N5 分词实测

首轮使用 Kuromoji 0.1.2 附带的 IPADIC 字典。用词典原形核对 N5 词形骨架和已建 N5 词汇知识点。骨架词允许暂时没有教学 ID。相同词形的各义项都列为候选，如「聞く」的听和询问。只从假名读法匹配到的词形列为读法候选。词典查得到但本项目词表未收录的词，与分词器的未知项分别报告。助词和助动词单独计数。[Kuromoji API](https://github.com/takuyaa/kuromoji.js#api) · [字典与许可说明](https://github.com/takuyaa/kuromoji.js/blob/master/NOTICE.md)

首轮实测使用当时的 83 条 N5 例句草稿。实测有 250 次词形收录、230 个助词或助动词、103 个标点或符号。250 处人工词汇标注均包含在候选中，语料内的词表未收录、分词未知和仅凭读法匹配均为 0。这个结果反映该批样例的候选覆盖。样例本身的词表范围较窄，无法据此估计对范围外词汇的识别率。

人工抽查了 16 个原形与切分目标，全部匹配。在 4 个教学词条边界样例中，「お茶」「ご飯」「日本語」「日曜日」也都作为一个词返回。可按下列语料编号在 [JSON 报告](development.md#n5-分词报告)中复核。

| 样例 | 语料编号与预期原形 |
| --- | --- |
| 活用和切分 | `s.n5.w.003` い→いる，`.005` 行き→行く，`.007` 読み→読む，`.011` あり→ある，`.013` 飲み→飲む，`.014` 食べ→食べる，`.016` 買い→買う，`.020` 勉強→勉強、し→する，`.021` 来→来る，`.022` 会い→会う，`s.n5.g.010` 帰り→帰る |
| 词形和多义 | `s.n5.w.025` 今日，`.039` 与 `.051` 各一处「聞き→聞く」，`s.n5.g.031` 図書館 |
| 教学词条边界 | `s.n5.w.013` お茶，`.014` ご飯，`.020` 日本語，`.032` 日曜日 |

回归用例另覆盖「検討」的词表缺项、`QZXV` 的分词未知和「わたし」的读法候选。「椅子」会被标为词表未收录，因为现有骨架只写「いす」。词表提示仍需考虑异写和上下文义项。

### N5 独立语料实测

2026-12-02 用 UD Japanese-GSD r2.18 测试集的 9 句短句核对 Kuromoji。UD 短单位词切分和 UniDic 原形作为外部对照。Curve 另按当前 N5 词形和复核后的语法用法标注 21 处词汇及 8 处语法，涵盖复合词、活用、异写、生词和范围外接续。样本按这些情形选取，所得比例仅描述本批。 [UD Japanese-GSD r2.18](https://github.com/UniversalDependencies/UD_Japanese-GSD/tree/r2.18) · [样本编号和标注](../tools/fixtures/n5-independent-segmentation.json)

| 检查 | 结果 |
| --- | --- |
| UD 非标点参考词 | 65 处中，60 处表层词和位置一致，49 处表层词、位置和原形都一致 |
| 11 处范围内词 | 识别 10 处，误报为范围外 0 处，1 处未判定 |
| 10 处范围外词 | 识别 9 处，漏报为范围内 0 处，1 处未判定 |
| 8 处语法用法 | 人工标注 4 处范围内用法和 4 处范围外用法 |

`test-s290` 的教学词「誕生日」和 `test-s450` 的范围外词「槍槓」都被切开，两个词无法作为整体判定。`test-s15` 的「この」与 UD 的「此の」只有词典原形写法不同，仍识别为已收录。仅按词表也无法识别 `test-s205` 的动词句名词化「行くのが」和 `test-s240` 的「〜きる」用法。读法候选、分词未知和切分未对齐在报告中保留为未判定。后续实时生成应在学习者已学词形上单独验证词表边界，语法用法由人工标注用于对照。

在仓库根目录下载固定版本，再运行离线报告。工具核对测试集的 SHA-256，`--json` 会输出逐句参考切分、标注及实际分词。

```powershell
New-Item -ItemType Directory -Force .local | Out-Null
Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/UniversalDependencies/UD_Japanese-GSD/r2.18/ja_gsd-ud-test.conllu' -OutFile .local/ja_gsd-ud-test.conllu
docker compose run --rm -T tools npm run --silent content:segment -- --independent
docker compose run --rm -T tools npm run --silent content:segment -- --independent --json
```

外部数据来自 Universal Dependencies 的 UD Japanese-GSD 贡献者和 Google Universal Dependency Treebanks v2.0。上游形态和依存标注采用 CC BY-SA 4.0，原句权利由原权利人保留。源文件保留于本地忽略目录，仓库只登记样本编号和 Curve 的词汇及语法对照。 [上游署名及原句条款](https://github.com/UniversalDependencies/UD_Japanese-GSD/blob/r2.18/README.md#acknowledgments) · [Google UDT 论文](https://aclanthology.org/P13-2017/) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

## 内容批次与发布

独立内容发布配置将基础录音、随录音交付的索引和许可说明，以及分级教学包中的正文与录音置于只读挂载。应用从镜像读取基础教学 JSON。固定 MP3 由网站源站的 `/audio/` 路径提供，后续再接入 CDN。学习中的假名和「は」「へ」例句通过课次入口匹配播放。学习者 SQLite 保存账号、断点和作答记录。[独立内容发布](release.md#独立内容发布) · [学习流程](../src/server/learning.ts)

N5 全量内容先离线编写和交叉复核。课程使用已审文字和通过复核的录音，按课次分批接入。起步课对话、听写和其他依赖播放的任务随录音一起开放。既有教学 ID 和已校对的录音可按对应义项和读音复用。[N5 全量复核入口](content-staging/n5/full/README.md)

两批的起草、复核和配音经验，以及文字先接入、录音后补的方案，见[内容制作复盘和后续指南](content-production-guide.md)。

### 文字先行试点

试用学员完成第 3 节起步课后，可以在起步手册的「补充阅读」查看「确认姓名与身份」。首批复用第 4 课已审的三句对话，按原行标识、当前复核版本入库，附按需展开的假名和中文译文。手册阅读不产生作答或课程完成记录。正式第 4 课已经随已审录音开放。[已审对话](content-staging/n5/full/documents/curriculum.md) · [文字内容目录](../content/starter-text-readings.json)

### N4 及以上内容制作

早期 N5 MVP 在 `content/` 里整理教学内容。N5 续编课的课程安排随镜像发布，已审正文版本、录音关联和 MP3 保存于只读挂载的教学包。N4 起沿用 N5 全量批次的离线复核流程。[独立内容发布](release.md#独立内容发布)

1. **先定范围。** 按级别列出拟教的知识点和高频词，记录分级来源及版本，标明词频依据。优先核对 OpenJLPT 固定快照，记录版本、提交和来源级别。结合先修知识、学习者词汇量、可用的真题及语料确定 Curve 的教学级别与要求，分别记录来源分级和本项目的安排。跨级引入可先安排理解或识别，后续再展开产出。 [OpenJLPT](https://github.com/evanclan/OpenJLPT) [JLPT 官方 FAQ](https://www.jlpt.jp/e/faq/index.html)
2. **核对已有条目，再起草。** 同一用法或义项沿用知识点 ID，同形的不同义项及同一句型的不同用法各自建条目。按本级安排选择复用、扩展或首次引入，再按拟教内容补充讲解、例句和练习。只有实际安排教学或复习的级别需要建卡。 [分级教学卡](architecture.md#25-分级教学卡) · [词卡精简与中日词义提醒](content-production-guide.md#词卡精简与中日词义提醒)
3. **交叉复核。** 沿用本次的 Markdown 表，按条目 ID 和版本登记意见。由独立复核者先看草稿，可沿用 DeepSeek。Codex 再对照来源和内容逐条复核，落实核实后的修改，把有争议的意见和理由交给发起人确认。 [复核表](content-review.md#文本与作答复核)
4. **确认后收录。** 确认本批文字、作答及所需音频后，核对重复条目、引用与分词，再按批次导入正式内容库，保留来源与复核记录。候选镜像验收和上线沿用下方流程。

### 内容发布检查

试用和发布的学习目录只使用标为 `approved` 的语料。试用目录的 98 条已审语料包含前三课的 9 条、两条假名助词例句及续编课的 87 条。起步课依次开放，所用语料均须通过复核并带录音。离线校验仍可读取草稿。试用的句子录音地址依照已审语料开放，保留此前全量试听通过的词汇录音地址。词汇音频按词义标识、词形和读音校验。内容检查还校验录音文件存在。[三课验收](reviews/n5/starter-import-approved.json) · [助词例句复核](content-review.md#五十音和辨音) · [固定录音定稿](content-review.md#2026-12-01-邀请试用音频定稿)

内容加载会检查前置引用是否存在，并拒绝自引用和循环。现有易混关系继续随内容加载。需要新增的「です → でした」等前置关系，在对应的前置掌握可以通过题目验证后再启用。[语法复核](content-staging/n5/full/documents/grammar.md) · [掌握状态](architecture.md#32-掌握状态mastery)

1. **准备一批可审核的改动。** 按级别和主题整理知识点、语料、讲解及关联音频，记录本批新增、修订和审核状态。核对日语读音、用法、中文含义、词汇范围、来源及音频许可。面向学习者的语料通过复核后标记 `approved`。保留旧知识点 ID 的含义和已有课次引用的音频路径，避免改变旧作答的解释。若要拆分、合并或替换，先验证进行中的课次和历史复习，再决定使用新 ID、兼容映射或迁移。
2. **校验内容与真实播放。** 执行[本地内容和构建检查](development.md#安装与校验)，确认每个新增音频引用对应存在且可解码的 MP3，抽查登录后播放和分段请求。优先队列、重点队列和修订候选逐段人工试听。常规队列按[抽检规则](#录音抽检规则)处理。试听核对读音、词界和停顿、音调、首尾、清晰度及自然度。
3. **按程序与内容版本发布。** 保留许可说明、正文复核及录音选定记录。按[常规发布](release.md)交付兼容的应用版本，按[独立内容发布](release.md#独立内容发布)同步教学 SQLite、清单和新增 MP3。隔离演练验证已有用户能续学和复习、新内容进入预定阶段，以及历史地址可播放对应的试听定稿。上线验收记录 Git 提交、镜像摘要、内容版本、审核状态及受影响的音频。

### 内容复核与配音自动化

以下工作进入 M3 的离线内容流水线，首批用当前起步课复核表和已确认音频作验证样本。 [工作看板](kanban.md#m3-常规期待办)

| 工作 | 计划自动完成 | 需要确认的情况 |
| --- | --- | --- |
| 文本与作答复核 | 按批次用素材 ID、题型及内容版本生成 Markdown 表格，预填原文、注音、译文、讲解和判分样例。运行结构、引用、词汇范围及已确认判分样例的检查。按标识和版本收回表格意见，汇总差异和待修项，批准后回写状态及复核人。 | 日语自然度、用法、适用范围及新增可接受答案。存在版本冲突时确认意见对应的文本。 |
| 固定语音 | 按材料用途列出所需音频。按合成文本、注音、模型和音色复用已生成文件，只重跑新增、改动及失败项。检查可解码性并用日语语音识别初筛，按编号汇总转写差异、无法判断的读音及待试听录音。后续补统计费用、静音、首尾截断和异常停顿检查。发布前校验课程和兼容地址都取同一份定稿。 | 优先项、重点项和修订候选逐段试听。符合条件的常规录音经人工抽检确认后按批放行。 |

识别器只收到音频和通用转写要求。原句和注音留在本地比较。只有模型直接给出的假名序列能参与读音比较。结果含汉字或数字时保留为文字参考。助词「は／へ／を」不同于实际发音时，另写目标发音供比较。即使转写与原文一致，仍可能存在助词错读、同形词误读或异常停顿。[N5 首批试验](reviews/n5/starter-quantities-dates/README.md#音频和模型初筛)

合成输入的调整先用已知错读及正确对照做小批验证。[固定音频质量专测](reviews/2026-12-02-audio-quality-validation.md#对照安排)

#### 录音抽检规则

常规录音须由两个模型分别核对日文文字与实际发音，两边均对上参考，并由发起人确认人工抽检通过，才可按批放行本版录音。抽检样本和放行录音分别按 SHA-256 登记。候选录音、有退回或待确认记录的条目和其他风险队列逐段试听。录音变更后按新指纹复核。导入报告和教学 SQLite 分别保留逐段通过与抽检放行的记录。[本批放行记录](reviews/n5/dual-transcription-batch-2026-12-03.json)

N4 首批沿用 N5 的双模型筛查证据。按 N5 常规录音的人工验收结果，独立双模型已核实的 N4 常规录音可按当前 SHA-256 登记为模型筛查通过，保留抽检入口。有疑问的和重点录音仍逐段人工试听。 [N4 本地制作和试听](content-staging/n4/draft/README.md#本地制作和试听)

#### 回收试听结论

在项目根目录运行下列命令。输入是本批试听清单、浏览器导出的复核 JSON 和多候选时的人工选择表。报告由标准输出返回，可另存到批次目录。

```powershell
docker compose run --rm -T tools node tools/import-n5-audio-feedback.ts `
  .local/n5-full-audio/cosy-v2-full/review.json `
  .local/n5-cosy-v2-review-feedback.json `
  .local/n5-full-audio/cosy-v2-full/selected-voices.json `
  docs/reviews/n5/dual-transcription-batch-2026-12-03.json
```

脚本逐份核对录音文件的 SHA-256、原编号、共用编号和候选来源。只有记录了通过且文件指纹相符的当前录音进入 `reusable`。旧版意见保留在 `obsolete`，同一录音多个候选同时通过时按人工选择表处理。导入其他批次时，按报告中的素材 ID、原文和假名读音对齐正文版本，并保留录音指纹。

当前使用汇总的 779 条逐段意见及常规队列放行记录。665 段逐段通过、211 段抽检放行，含共用编号可回填 882 个素材引用。[N5 全量试听](content-staging/n5/full/README.md#全量音频试听)

#### 首批起步课试导入

第 1 至 3 课的[文本和判分表](content-review.md#已开放起步课)及[试听定稿](content-review.md#2026-12-01-邀请试用音频定稿)已绑定到[样本入库记录](reviews/n5/starter-import-approved.json)。预检核对课次、语料、知识点和讲解的正文版本，核对录音 SHA-256、分词结果及真实解码。6 道题用实际运行的判分器检查假名、罗马字、汉字和错答样例。

新词读音题默认显示词条的中文词义。需要单独编写词汇复习的产出线索时，在首次教学的课次中使用 `productionPrompts`。第 1 课的「水」在读音题使用默认词义，复习产出题使用「喝的水」。[本次修订](content-review.md#第一课读音提示修订)

```powershell
docker compose run --rm -T audio-tools npm run content:import-starter
docker compose run --rm -T audio-tools npm run content:import-starter -- --database .local/starter-content.sqlite
```

可用 `--review` 读取另一份同结构的起步课审核记录。指定 `--database` 后，整批写入独立 SQLite 内容库，按批次和内容版本留档。重新导入同一版本会返回新增 0 条。首次试导入包含 3 节课、9 条语料、6 道判分、17 个知识点和 17 份关联讲解。讲解中引用的其他例句仍按源目录 ID 解析。现行学习应用继续由发布目录读取课程，后续完整批次进入构建时入库流程。

排除五十音图和假名辨音，现有 N5 音频索引合计 769 条，含 678 条独立词汇和 91 条例句及起步课录音。按 N5 及 N4 当前词表规模、每个词约配一条例句、每个语法点配一到两条例句估算，两级做完约 2,800 至 3,100 条。现有例句计入总数。跨用途复用及最终取舍会改变总量。N3 起的常规材料提供假名注音，原声听力按选材规则另外处理。[N4 当前范围](content-staging/n4/README.md) · [内容来源](product.md#8-内容来源)

#### N5 全量文字离线入库

离线导入以 [N5 分册复核表](content-staging/n5/full/documents/README.md)的当前版本为依据。程序从暂存正文重新计算条目版本，核对表中结论为「通过」，并检查编号、复用例句及课程和概念引用。若有一条待复核或版本不符，先更新复核后再导入整批。

```powershell
docker compose run --rm -T tools npm run content:import-n5-text
New-Item -ItemType Directory -Force .local | Out-Null
docker compose run --rm -T tools npm run content:import-n5-text -- --database .local/n5-reviewed-text.sqlite
```

当前批次含 1,390 个唯一条目，包括 686 个词汇义项、86 条语法、539 项汉字读音、18 张概念卡、31 节候选课程、12 份综合材料和 18 条数量与时间语料。指定数据库后在独立 SQLite 里保存每条文本、素材 ID、分册来源、复核版本和意见。重复导入同版新增 0 条。此批保留文字注音和实音说明，录音按复核结论另行回填。学习应用按正式课程和题型逐批开放。

#### N5 已审录音与文字内容包

在项目根目录运行打包命令。工具读取原始配音计划、试听清单、最终意见和选定音色，并按素材 ID 核对原文及假名。共用录音只存一份 MP3，每个素材仍保留各自的正文。数据库中的每条音频关联包含素材 ID、录音地址与 SHA-256、审核意见、所属词条或材料及其已审正文版本。

```powershell
docker compose run --rm -T tools node tools/package-reviewed-n5-audio.ts `
  --batch-approval docs/reviews/n5/dual-transcription-batch-2026-12-03.json `
  --output .local/n5-reviewed-content-2026-12-03-r3
docker compose run --rm -T tools node src/content/n5-audio-package.ts .local/n5-reviewed-content-2026-12-03-r3
```

包内含 `n5-content.sqlite`、`manifest.json` 和 `audio/`。SQLite 同库保存 1,390 条已审文字和 882 条音频关联，配套 876 份 MP3。校验逐个复算文件指纹，并把录音链接与同库的正文版本对账。每次打包使用新输出目录。完整包用于建立可复核的基线，后续按[独立内容发布](release.md#独立内容发布)交付数据库和新增或替换的音频。

#### N5 正式教学目录

用已核验的 r3 复核包构建正式内容包。应用在试用范围挂载该目录时，优先从 SQLite 的 `n5_teaching_catalog` 读取正式目录。旧版复核包仍按原有课程目录运行。

```powershell
docker compose run --rm -T tools node tools/materialize-n5-teaching-package.ts `
  .local/n5-reviewed-content-2026-12-03-r3 .local/n5-teaching-content-2026-12-03-r7
docker compose run --rm -T -e CURVE_N5_CONTENT_DIR=/workspace/.local/n5-teaching-content-2026-12-03-r7 tools npm run content:check
```

正式目录按稳定编号保存词条、讲解、例句、课次和引用。编排会保留原始 1,390 条复核记录及其版本，逐类核对正式目录覆盖数，再从新 SQLite 只读回读。Linux 容器生成的内容目录和文件以只读权限交付运行账号。新增教学语料只有在录音原文、假名及文件指纹能与已有通过记录对上时才绑定。课程顺序、听读前置和掌握证据仍按学习应用校验。

686 个已审词汇义项均关联已有主读音。700 条不同的词汇例句和 103 条语法例句均有已审录音，其中合计 79 条曾暂缓开放的例句，现用的文字已通过复核，录音也按原试听编号、路径和 SHA-256 核对通过。复用同一例句或录音的条目继续使用同一份素材。正式目录保留既有课程使用的 5 个组合时间与数量词条。[历史音频定稿](content-review.md#2026-12-01-邀请试用音频定稿) · [录音指纹记录](../content/audio/n5-legacy-reviewed-audio.json)

本地 r5 教学库 SHA-256 为 `a87c20c08a43ea6e5843cf6ab7e54a41ea3a3dfb6520fa3f25a725ce863e2d12`。实际挂载验收通过，复习、阅读、理解题、产出、小结和次日准备可继续运行。从 r3 差量重建时复用全部 876 份 MP3，教学 SQLite 与本地完整包逐字节一致。

本地 r7 增补单独保存 8 个新词条、3 个新语法用法、5 个既有条目更新和 12 份听读的前置映射。每份映射绑定原已审材料版本。饮食温度使用独立词条「温かい」，同音的「暖かい」继续用于天气。额外保留「分」的「ふん／ぷん」及「じゃ／じゃあ」的可接受读法。[增量复核表](reviews/n5/fixed-listening-linking.md)

r7 教学库 SHA-256 为 `084ae03bb42f41bff869b27979c1b77e5ed60581029a042931609e91ab1e1188`。挂载后通过目录校验和常规学习流程演练，原有 876 份 MP3 可全部复用。

r8 修订了第 1 课「水」的读音题和复习产出题，同步写入先前修订的「ぢ、づ、を、ヲ」提示。r7 到 r8 的差量复用全部 876 份 MP3，归档重建后的教学库与本地构建一致。r8 已与支持 `productionPrompts` 的程序配套上线。 [差量归档与恢复](../content-archive/README.md#从归档恢复) · [上线记录](operations.md#2026-12-04-假名学习预算和阶段衔接发布)

#### N5 日课接入

完成平假名出口测试和 25 节核心起步课后，可进入 N5 日课。片假名词随片假名出口测试开放。日课按义项、用法和读音的稳定编号排题，遵循已审前置，并优先安排固定听读需要的知识点。先复习到期的题，再用剩余时间学习新内容。已审例句、注音和录音随教学卡展示。[验收命令](development.md#n5-全量日课验收)

| 内容 | 实际练习覆盖 |
| --- | --- |
| 699 个词汇义项 | 全部可练产出，574 个使用可唯一定位的已审例句填空，125 个使用义项提示回忆。517 个可练汉字词读音，666 个可从假名独立辨义，654 个可听辨，686 个有可播放的已审主读音。 |
| 89 个语法用法 | 79 个用法有接续题，10 个用法有理解题。优先使用已审文稿中的独立练习。 |
| 539 项汉字读音 | 使用已审例词提示字在实际语境中的读音。相同写法的多个读音按词例、语体或在重叠词中的位置区分。 |
| 18 张概念卡与 18 条数量和时间例句 | 达到卡片前置后在日课资料中查阅，概念检查用于自查。 |
| 12 份固定听读 | 每份仍检查对应学员的前置记录，听后可显示正文及对应的 3 道自查题。 |

词汇辨义只显示假名，同音异义缺少语境时省略单词辨义与听辨。适用多个读法的词按已审答案判分，使用不同读法表达不同含义的词各按义项判分。没有匹配录音的词仍可做适用的文本题。已审录音沿用 r7，无新增录音。

### 文件导出与导入

N5 已上架的录音与教学库，以及 N4 在审的原始和所选修订录音，随对应清单和复核记录保存在私有源码仓库的[教学音频归档](../content-archive/README.md)。按归档 SHA-256 和恢复步骤取回原件。更新已采用的录音或复核状态时，同步保存对应版本。生产继续使用验收后的发布包和只读内容挂载。

日常交接使用 Git 提交。需要单独交接文件时，可从已审核提交导出整个 `content/`，同时交接提交号、兼容的应用版本、内容范围、审核/许可和压缩包的 SHA-256。以下命令在 Windows 开发机的仓库根目录执行。

```powershell
$revision = git rev-parse --short=12 HEAD
New-Item -ItemType Directory -Force .release | Out-Null
$bundle = ".release/curve-content-$revision.zip"
git archive --format=zip "--output=$bundle" $revision content/
Get-FileHash -Algorithm SHA256 -LiteralPath $bundle
```

接收方先核对提交、SHA-256、归档路径和许可，在暂存目录解包。只接收 `content/` 下预期的普通文件，拒绝越界路径及符号链接。将审核通过的文件合并到开发分支，检查 Git 状态与内容差异，再执行上面的校验及镜像发布。首批起步课已在独立 SQLite [试验内容入库](#首批起步课试导入)，M3 将扩展为构建时入库。实际学习者数据的导出与恢复见 [SQLite 流程](operations.md#sqlite-备份与恢复)。
