# N5 语法草稿核对记录

语法草稿覆盖项目词法骨架的 81 个参考编号，共 80 个教学条目。比较基准「より」和「の方が」合在同一条，其余参考编号各有一条。20 个现有教学编号及例句、讲解继续复用。其余 60 个条目提供原创例句、全句平假名、中文译文和接续说明。80 个条目各有一道候选练习。[语法草稿](grammar.json) · [原语法骨架](../../../../content/n5-grammar-skeleton.json)

## 用法与读音依据

| 内容 | 本批处理 | 来源 |
| --- | --- | --- |
| 「に」「から」「まで」 | 「日曜日に」标动作时点，「一週間に二回」按时间单位说明频率。现有「から」「まで」核心例句保留地点起点及终点，时间用法随课程通知和作息语料呈现。持续到某个时点用「まで」，完成期限可用「までに」 | [东京外国语大学《格助词》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/053.html) |
| 「や」「と」「ね」「よ」 | 列举时说明「や」给出部分实例。「ね」和「よ」给明显语境，分别练共同确认和主动告知 | [东京外国语大学《NやN》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/048.html) · [《终助词》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/096.html) |
| 比较、约数及时间 | 把比较基准和判断对象放在同一张卡。首次区分「ごろ」的近似时点和「ぐらい」的近似用时、数量，同时注明「八時くらい」也可表达约八点 | [国际交流基金《比较》](https://www.kyozai.jpf.go.jp/kyozai/material/BTS00104/ja/render.do) · [《ぐらい／ごろ》](https://www.kyozai.jpf.go.jp/kyozai/material/BTS00019/ja/render.do) |
| 动词和形容词活用 | 用五段、一段和不规则动词说明「ない」「て」「た」形式，注明「行く→行って／行った」「買う→買わない」「来る→こない／きて」及「いい→よくて／よくない」。「ている」辨进行和结果状态，初次产出以进行为主 | [东京外国语大学《动词三类》](https://www.coelang.tufs.ac.jp/modules/ja/gmod/contents_m/explanation/039.html) · [《ている》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/044.html) · [《形容词连接》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/049.html) |
| 请求、许可及义务 | 并列「てください」「ないでください」「てもいい」「てはいけない」「なければならない」「なくてもいい」，各自用具有明确行为和限制的情境来辨析 | [东京外国语大学初级文法目录](https://www.coelang.tufs.ac.jp/mt/ja/gmod/steplist.html) · [国际交流基金《いろどり》初级语法练习](https://www.irodori.jpf.go.jp/assets/data/resources/Grammar_Worksheets_Y.pdf#page=48) |
| 「でしょう」 | 首轮题用天气语境识别推测，简述询问确认用法。另两条首轮识别项为义务的双重否定和名称的「という」 | [东京外国语大学《でしょう》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/075.html) |
| 假名书写与发音 | `reading` 给学习者看，使用正常书写。`spoken` 记录朗读比较时要用的实际发音，按语境标出助词「は／へ／を」的「わ／え／お」。保留词内的「は」「へ」，如「走る」「部屋」 | [国际交流基金《入门语法》表记与发音](https://md.jpf.go.jp/userfiles/file/2018/Lengua%20Japonesa/Gramatica/A1-JP_rev.pdf#page=12) |

## 交叉复核

DeepSeek 对 80 条逐条给出结果，共提出 13 项意见。复核后修改频率「に」及复用「から」「まで」的三道题，让题目与接续和所测用法一致。其余 10 项围绕助词发音写法，保留 `spoken` 中逐处标出的实际发音，其中一项也在意见正文判定当时写法正确。其后根据词表减少示例里的生词，保留「温かい」等需按义项说明的写法。

离线校验确认参考编号无缺项，80 个教学标识唯一，20 组引用可解析，60 个新例句与现有语料及本批短文没有重复。选择题有唯一匹配答案，原句附全句假名，`spoken` 的改写只出现在可明确核对的助词位置。分词提示主要来自量词与句型切分，也列出「青葉」等明示的专名。分词结果用于定位需核对的词，不单独决定教学等级。

## 本地增补

原有 81 个参考编号继续对应上游快照。新增的 6 个参考编号单独登记，用于 Curve N5 教学。 [增补编号](grammar-supplements.json) · [复核表](documents/grammar.md)

| 内容 | 编排与区分 |
| --- | --- |
| 「しか〜ない」 | 在「だけ」和否定词尾之后教。对照「百円だけあります／百円しかありません」。 [东京外国语大学《副助词》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/095.html) |
| 「ずつ」 | 学过基础量词后教「二つずつ」的逐项分配，再认识「少しずつ」的渐进意思。 [国际交流基金《いろどり》入门第 16 课](https://yg.jpf.go.jp/wp-content/uploads/2023/09/Grammar_Worksheets_%E5%85%A5%E9%96%80.pdf#page=45) |
| 物品授受 | 三条相邻学习，先识别主语是给的人还是收的人，再根据东西是否给自己一方选动词。动词て形的授受进入后续用法。 [东京外国语大学《やりもらい》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/courses/c01/lesson22/step1/explanation/085.html) |
| 「〜とき」 | 和「前に／後で」一起回看。使用出门前关灯、到站时打电话的例子对照动词原形和た形。 [东京外国语大学《〜とき》](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/093.html) |
