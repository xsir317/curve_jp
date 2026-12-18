# N4 至 N5 及起步课习题修订复核意见

2026-12-19 · 项目内复核 · **仅给意见，不改题稿**

复核对象为基于 `a84b15b` 的本批工作区改动（复核时尚未提交）：[N4 题库](../../content/n4/questions.md)、[N4 语法稿](../content-staging/n4/draft/grammar.md)、[N4 场景稿](../content-staging/n4/draft/materials.md)、[N4 教学卡稿](../content-staging/n4/draft/teaching-cards.json)、[N5 语法稿](../content-staging/n5/full/grammar.json)（及[文稿](../content-staging/n5/full/documents/grammar.md)）、[N5 概念稿](../content-staging/n5/full/concepts.json)（及[文稿](../content-staging/n5/full/documents/concepts.md)）、[起步概念稿](../../content/n5-starter-concepts.json)、[起步续学稿](../../content/n5-starter-continuation.json) 与相关构建脚本。送审表见 [外审稿](2026-12-19-starter-n5-n4-question-review.md)。

## 结论

**修订方向正确，建议先处理「需改」4 处，再交外部复核。** N4 多数语法题改为同一句只换连接形式的最小对立，N5 与起步替换题重新要求按情境组织已学语言，上一批 `2ddd86b` 提出的 7 处意见已全部落实。

存在 1 处考查维度错配、1 处概念检查只改一处、1 处文稿重复字、2 道仅两选项且其中一题干扰项不自然。外审前修掉成本最低。

## 核对结果

| 项 | 结果 |
| --- | --- |
| 范围与计数 | N4：76 道修订题（语法 60、辨析 6、场景 10）＋3 张手写词汇样卡＝79；N5：9 道语法＋1 条概念检查；起步课：4 道替换练习＋1 条概念检查。合计 94，与外审稿汇总一致 |
| 外审稿一致性 | [外审稿](2026-12-19-starter-n5-n4-question-review.md)的 79／10／5 行逐行对照源稿一致；N4 场景稿的 10 处理解说明与听力题一致；例外见「需改」第 2、4 条与「建议」第 3 条 |
| 上一批意见落实 | `2ddd86b` 已修完上轮 7 处：N2 两处拼接、N1 重复与删词残留 3 处、「旧い資料」改「古い資料」等，均已核实 |
| N5 复核表 | `node tools/build-n5-content-review.mjs --check` 通过；稿内 14 条新版本待复核（9 语法＋1 概念＋4 起步）与说明一致 |
| 起步续学构建 | `node tools/build-n5-starter-continuation.mjs` 重跑输出与当前 `content/n5-starter-continuation.json` 逐字节一致 |
| 选项结构 | N4 修订题 76 道全为选择题，其中 74 道有 3–4 个选项、2 道仅 2 个；正答位置 A 33／B 25／C 18（修订前 26／35／15），无单调偏置；无重复选项、无正答不在选项内 |
| 长度线索 | 修订后 N4 选项平均长度由 4.8 字升至 12.3 字，正答为最长项的占 54%（平均比干扰项长 1.5 字），见「建议」第 2 条 |

**未验证**：工作区 `node_modules` 为空，`npm test` 与 `npm run typecheck` 未在本次复核中复跑。外审前应以 `docker compose run --rm tools npm test`、`npm run typecheck` 确认。

## 需改（4 处）

1. **`q.n4.v511.meaning` 考查维度错配**（[teaching-cards.json:169](../content-staging/n4/draft/teaching-cards.json)）：题面已改为给「本を開く／ドアが開く」选读音（ひらく／あく），而 [card.n4.v511:229](../content-staging/n4/draft/teaching-cards.json) 已把读音挂在「读音」维度、`q.n4.v511.reading` 也考读音；该题仍挂在「知义」维度（[同文件:230](../content-staging/n4/draft/teaching-cards.json)），结果「知义」没有对应练习。修改意见：改回词义／用法题（如问哪句表示有人把东西打开、选项不直接给出读音），或改编号并把卡片「知义」维度改挂到新的词义题、另把该题归入读音维度。
2. **`q.c.時間のに.1` 只改了一处**：[起步概念稿](../../content/n5-starter-concepts.json)与[外审稿:130](2026-12-19-starter-n5-n4-question-review.md) 已是新题面「要明确标出起床的具体钟点，应填哪个助词？」，但 [N5 全量概念稿:109](../content-staging/n5/full/concepts.json) 与[概念文稿:16](../content-staging/n5/full/documents/concepts.md)仍保留旧题面「「七時（　）起きます」中的空格可填哪个时间助词？」且结论仍为「通过」。修改意见：若全量概念稿仍是 N5 复核基线，应同步题面并重新标待复核。
3. **N4 场景稿重复字**（[materials.md:68](../content-staging/n4/draft/materials.md)）：`- 辨认。辨认「还亮着」是应当趁着出门的一段时间。` 重复「辨认」，删去其一。
4. **两道仅两选项的题**（[N4 题库:41](../../content/n4/questions.md)、[:137](../../content/n4/questions.md)）：`n4-gc02-1`、`n4-gc04-1` 各只有 2 个选项，其余 74 道修订选择题均 3–4 个。尤其 `n4-gc02-1` 的干扰项「昼休みの間、本を一冊読み終えました。」搭配不自然，实际靠病句而非最小对立区分。修改意见：至少补足第三项；`n4-gc02-1` 可改为「間＋持续动作／間に＋完成动作」的自然最小对立。

另请确认：`q.n4.v183.giver`、`q.n4.v582.receiver`（[teaching-cards.json:150](../content-staging/n4/draft/teaching-cards.json)、[:157](../content-staging/n4/draft/teaching-cards.json)）是“选授受动词补句”，选项为日语形式，仍挂在「知义」维度且无 `requirementId`。若口径上“选形补句”属于产出而非知义，需同步调整维度。

## 建议

1. **仍有可绕过线索的题**（外审「遮住目标」预计会登记）：
   - `n4-gc03-1`（[:42](../../content/n4/questions.md)）：原形／ている／た形本身已给出三阶段，不依赖「ところ」；
   - `n4-tokoro-da-1`（[:34](../../content/n4/questions.md)）：「今＋食べた」即可锁定“刚吃完”，C“过去经验”被时点排除；
   - `n4-ta-bakari-1`（[:33](../../content/n4/questions.md)）：由「先週」＋排除 A/C 即得 B；
   - `n4-hazu-da-1`（[:128](../../content/n4/questions.md)）、`n4-hazu-ga-nai-1`（[:129](../../content/n4/questions.md)）、`n4-rashii-1`（[:123](../../content/n4/questions.md)）：句中「もう九時」「休み」「聞いた話」本身已交代推断依据，干扰项明显不成因果。
2. **长度线索与阅读量**：正答为最长项的占 54%；明显偏长的有 `n4-te-shimau-chau-1`（[:11](../../content/n4/questions.md)，正答 24 字 vs 6／15）、`n4-dasu-1`（[:17](../../content/n4/questions.md)，14 字 vs 5／5）。建议压缩正答或补齐干扰项，N4 阶段尽量保持短句。
3. **表述细节**：
   - `n4-gc04-1` 反馈「去掉「ます」后的「降り」」（[:137](../../content/n4/questions.md)）建议写全为“ます形「降ります」去掉「ます」”；
   - `n4-hazu-da-1` 题干「以怎样的口气」与选项“依据／推断”口径不一，可改“作出怎样的判断”；
   - `n4-noni-purpose-1` 选项 A「装书是评价这个箱子方便与否的用途」（[:104](../../content/n4/questions.md)）建议改“装书是这个箱子用起来方便的用途”；
   - `n4-nai-to-ikenai-nakucha-1`（[:80](../../content/n4/questions.md)）选项末尾带「。」，与其他 N4 选项体例不一致；
   - `g.n5.goro`（[grammar.json:1838](../content-staging/n5/full/grammar.json)、[grammar.md:77](../content-staging/n5/full/documents/grammar.md)）题干「时间还有浮动」可改“时间前后有浮动／时间还不确定”；
   - `c.カタカナの長音と小文字` 的「按几拍数」（[concepts.json:186](../content-staging/n5/full/concepts.json)）可改“算几拍”；
   - `starter.17` 的可接受答案：[续学稿](../../content/n5-starter-continuation.json)只收「今、先生が…」「今、先生は…」2 组，[外审稿:128](2026-12-19-starter-n5-n4-question-review.md) 还列了「先生は今…」。若该说法可接受应补进 JSON（含假名），否则外审表应删去；也可一并考虑「先生が今、言葉の意味を教えています。」。

本次只做复核，未改动任何题稿。
