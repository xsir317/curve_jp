# 学习内容

| 内容 | 当前产出 |
|---|---|
| 五十音 | 平假名、片假名各 71 项，含 46 个基本字、20 个浊音和 5 个半浊音。每项记录读音、字源或加符号的说明、行分组和中文提示。平片假名共用 71 份单音。[假名数据](../content/kana.json) |
| 平假名辨音 | 清浊音、长短音和促音各 5 组。每组可播放任一选项，共用同声线。91 份 MP3 覆盖平假名单字及每组两侧。[题组](../content/kana-discrimination.json) · [音频来源](../content/audio/kana/NOTICE.md) |
| N5 词汇骨架 | 674 个参考词形及其读音和级别。[词表](../content/n5-vocabulary-skeleton.json) · [来源和许可](../content/n5-vocabulary-NOTICE.md) |
| N5 语法骨架 | 81 条参考句型，现有 20 个教学用法已关联，61 条参考句型待展开为样例。[句型](../content/n5-grammar-skeleton.json) · [来源和许可](../content/n5-grammar-NOTICE.md) |
| N5 词汇样例 | 50 个词形、51 个义项，包括「聞く」的“听”和“询问”。[知识点](../content/n5-words.json) · [例句](../content/n5-word-materials.json) · [讲解](../content/n5-word-explanations.json) |
| N5 语法样例 | 20 个用法，包含助词「に」「で」「と」的不同用法、礼貌体和疑问句。[知识点](../content/n5-grammar.json) · [例句](../content/n5-grammar-materials.json) · [讲解](../content/n5-grammar-explanations.json) |
| N5 概念 | 首批 10 个概念、22 个原创例句，已核对 54 个现有内容引用。草稿供语言复核及后续课程接入。[概念清单](n5-concepts.md) |
| M2 起步期课程 | 确认饮品、找书、早上喝什么，共三课固定对话和音频。[首批起步期课程](#起步期固定课程) |

词汇骨架按词形汇总。进入教学样例时，按义项分配知识点 ID，例如 `w.聞く.1`、`w.聞く.2`。样例中「私」使用日常读法「わたし」，「ご飯」保留常见写法，「パン」的读音字段统一写成平假名，「日本語」是为入门教学补充的。读音和写法参考日本国际交流基金教材。[《いろどり》入门词表](https://www.irodori.jpf.go.jp/assets/data/wordlist_X.pdf)

假名 `reading` 记录发音用罗马字。`を`、`ぢ`、`づ` 的读音分别记作 `o`、`ji`、`zu`，中文提示另列常用键入方式 `wo`、`di`、`du`。同音字的听辨题需要词语或字形线索。拗音、促音和长音随例词讲解。[日本文部科学省假名表](https://www.nihongo-ews.mext.go.jp/contents_files/download/?cfid=106&content_id=421) · [北海道博物馆平假名字源表](https://www.hm.pref.hokkaido.lg.jp/wp-content/uploads/2025/01/hiragana-kanji-ichiran.pdf) · [《日本大百科全书》假名条目](https://kotobank.jp/word/%E4%BB%AE%E5%90%8D-45691)

辨音题的两个 `kana` 值供展示，`text` 供合成引擎选择读法。实际播放哪一侧决定正确选项。若同一词在词表采用不同写法，可用 `vocabularyForm` 指定确认过的词形，试听清单按词形和读音关联两种用途。将词汇排入新学时，同一义项只使用一个知识点，辨音材料和书写别名引用同一义项。代表题组有「か／が」「おばさん／おばあさん」「さか／さっか」。[东京都教育委员会日语教学手册](https://www.spt.metro.tokyo.lg.jp/kyoiku/static/dbook/japanese/pageindices/index63.html) · [国际交流基金特殊拍研究](https://www.jpf.go.jp/j/project/japanese/teach/tsushin/research/031.html)

## 五十音图

独立查阅页位于 `/kana`，按清音、浊音、半浊音和拨音展示 71 组假名。每格对照平假名、片假名、各自的字源和罗马字读音，两种写法共用对应的 MP3。学习、复习、查阅和历史兼容地址使用同一套试听定稿。「打印 A4」将整张表排在一页横向纸面上。[假名数据](../content/kana.json) · [音频来源](../content/audio/kana/NOTICE.md)

## 例句与验证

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

`content:check` 验证引用、课程顺序和起步期的假名限制。目标知识点须出现在本课对话中，替换练习使用前面或本课对话已出现的词汇和语法。加入这批文字稿后，`content:segment` 共检查 91 条，271 处人工词汇标注均找到候选。课程语法的使用条件与训练时可接受的答案仍需教学复核。

## N5 批量配音

2026-12-01 使用 CosyVoice-v2 的日语女声 `loongtomoka_v2` 一次生成固定音频。现有内容包含 91 份假名和辨音音频、678 个词形与读音组合及 91 条例句和起步期句子，共 860 份新 MP3。语法使用完成的日文例句展示读音，61 条尚待展开的参考句型后续按新增例句配音。[假名音频来源](../content/audio/kana/NOTICE.md) · [N5 词汇索引](../content/audio/n5/vocabulary.json) · [N5 音频来源](../content/audio/n5/NOTICE.md)

例句使用含汉字的日文原文合成，假名读音用于学习界面。初学「は」「へ」时可分别听单音及「私は学生です。」「友達と学校へ行きます。」两个例句。词汇音频按词形和读音存放，例句按稳定的语料 ID 存放。课程复用例句时使用同一个音频文件。

独立词汇统一使用词汇索引的假名 `reading` 合成，数字、日期、年龄、计数词和多音字沿用词条指定的读音。提交给语音服务的 `text` 由假名和句号组成，词形留作教学展示。缺少假名注音时，合成计划生成失败并报告素材 ID。完整例句保留上下文，句中的数字或易误读词若需指定读音，可在合成文本中将相应词形改成目标假名。

生成[全量试听页](content-review.md#邀请试用批次的可播放素材)时会导出 `.local/audio-review/vocabulary-plan.json`。数字专批可用同一次生成的 `.local/audio-review/number-plan.json`。词汇录音还不存在时，可运行 `docker compose run --rm -T tools node tools/build-audio-review.mjs --vocabulary-plan`，直接从词汇索引导出 JSON。重跑放入新的候选目录，复听时比较完整发声、词中停顿及首尾听感。

音频经人工复听后随内容存入 `content/audio/`。固定 MP3 的发布路径见[发布检查](release.md#切换验收与回滚)。

## N5 分词实测

首轮使用 Kuromoji 0.1.2 附带的 IPADIC 字典。用词典原形核对 N5 词形骨架和已建 N5 词汇知识点。骨架词允许暂时没有教学 ID。相同词形的各义项都列为候选，如「聞く」的听和询问。只从假名读法匹配到的词形列为读法候选。词典查得到但本项目词表未收录的词，与分词器的未知项分别报告。助词和助动词单独计数。[Kuromoji API](https://github.com/takuyaa/kuromoji.js#api) · [字典与许可说明](https://github.com/takuyaa/kuromoji.js/blob/master/NOTICE.md)

首轮实测使用当时的 83 条 N5 例句草稿。实测有 250 次词形收录、230 个助词或助动词、103 个标点或符号。250 处人工词汇标注均包含在候选中，语料内的词表未收录、分词未知和仅凭读法匹配均为 0。这个结果反映该批样例的候选覆盖。样例本身的词表范围较窄，无法据此估计对范围外词汇的识别率。

人工抽查了 16 个原形与切分目标，全部匹配。在 4 个教学词条边界样例中，「お茶」「ご飯」「日本語」「日曜日」也都作为一个词返回。可按下列语料编号在 [JSON 报告](development.md#n5-分词报告)中复核。

| 样例 | 语料编号与预期原形 |
| --- | --- |
| 活用和切分 | `s.n5.w.003` い→いる，`.005` 行き→行く，`.007` 読み→読む，`.011` あり→ある，`.013` 飲み→飲む，`.014` 食べ→食べる，`.016` 買い→買う，`.020` 勉強→勉強、し→する，`.021` 来→来る，`.022` 会い→会う，`s.n5.g.010` 帰り→帰る |
| 词形和多义 | `s.n5.w.025` 今日，`.039` 与 `.051` 各一处「聞き→聞く」，`s.n5.g.031` 図書館 |
| 教学词条边界 | `s.n5.w.013` お茶，`.014` ご飯，`.020` 日本語，`.032` 日曜日 |

回归用例另覆盖「検討」的词表缺项、`QZXV` 的分词未知和「わたし」的读法候选。「椅子」会被标为词表未收录，因为现有骨架只写「いす」。词表提示仍需考虑异写和上下文义项。语法用法与超纲判断还需独立标注样例后评估。

## 内容批次与发布

应用镜像内的 `content/` 包含版本化 JSON、MP3 和来源许可说明。固定 MP3 由网站源站的 `/audio/` 路径提供，后续再接入 CDN。学习中的假名和「は」「へ」例句通过课次入口匹配播放。SQLite 保存账号、断点和作答记录，课程数据由应用从镜像读取。[内容加载器](../src/content/load.ts) · [学习流程](../src/server/learning.ts)

1. **准备一批可审核的改动。** 按级别和主题整理知识点、语料、讲解及关联音频，记录本批新增、修订和审核状态。核对日语读音、用法、中文含义、词汇范围、来源及音频许可。面向学习者的语料通过复核后标记 `approved`。保留旧知识点 ID 的含义和已有课次引用的音频路径，避免改变旧作答的解释。若要拆分、合并或替换，先验证进行中的课次和历史复习，再决定使用新 ID、兼容映射或迁移。
2. **校验内容与真实播放。** 执行 [本地内容和构建检查](development.md#安装与校验)，在候选镜像中确认每个新增音频引用对应存在且可解码的 MP3，抽查登录后播放和分段请求。按批次抽听普通读法、上下文读音、音调、首尾是否完整以及清晰度、响度和自然度。单个假名应清楚到足以模仿，长短音、促音及清浊音的对比应容易辨认。结构校验和当前健康接口只能覆盖部分检查。
3. **合并并随镜像上线。** 提交同批 JSON、MP3、许可说明和需要的加载或课程代码。按[常规发布](release.md)使用同一镜像版本传输、切换和回退。隔离演练验证已有用户能续学和复习、新内容进入预定阶段，以及当前和历史地址播放相同的试听定稿。线上抽查本次更新并记录 Git 提交、镜像摘要、级别和条数、审核状态及受影响的音频。内容规模明显增加时，先测量镜像层大小和发布耗时，再评估是否独立分发音频。

### 内容复核与配音自动化

以下工作进入 M3 的离线内容流水线，首批用当前起步课复核表和已确认音频作验证样本。 [工作看板](kanban.md#m3-常规期待办)

| 工作 | 计划自动完成 | 需要确认的情况 |
| --- | --- | --- |
| 文本与作答复核 | 按批次用素材 ID、题型及内容版本生成 Markdown 表格，预填原文、注音、译文、讲解和判分样例。运行结构、引用、词汇范围及已确认判分样例的检查。按标识和版本收回表格意见，汇总差异和待修项，批准后回写状态及复核人。 | 日语自然度、用法、适用范围及新增可接受答案。存在版本冲突时确认意见对应的文本。 |
| 固定语音 | 按材料用途列出需要配音的项目，沿用阿里云离线批量合成。按合成文本、注音、模型和音色复用已生成文件，只重跑新增、改动及失败项。统计合成量和费用，检查可解码性、静音、发声时长、首尾截断和异常停顿。发布前校验课程和兼容地址都取同一份定稿。 | 自动质检异常、读法有歧义的数字与多音字，以及单音、易混辨音和新音色抽样。按指定假名核对读音。 |

各级别是否配音由材料用途决定。N3 及以上的公开原声听力、文本阅读和真题按产品选材规则处理。 [N3 及以上内容来源](product.md#8-内容来源)

### 文件导出与导入

日常交接使用 Git 提交。需要单独交接文件时，可从已审核提交导出整个 `content/`，同时交接提交号、兼容的应用版本、内容范围、审核/许可和压缩包的 SHA-256。以下命令在 Windows 开发机的仓库根目录执行。

```powershell
$revision = git rev-parse --short=12 HEAD
New-Item -ItemType Directory -Force .release | Out-Null
$bundle = ".release/curve-content-$revision.zip"
git archive --format=zip "--output=$bundle" $revision content/
Get-FileHash -Algorithm SHA256 -LiteralPath $bundle
```

接收方先核对提交、SHA-256、归档路径和许可，在暂存目录解包。只接收 `content/` 下预期的普通文件，拒绝越界路径及符号链接。将审核通过的文件合并到开发分支，检查 Git 状态与内容差异，再执行上面的校验及镜像发布。内容导入数据库仍是 M3 的计划，实际学习者数据的导出与恢复见[SQLite 流程](operations.md#sqlite-备份与恢复)。
