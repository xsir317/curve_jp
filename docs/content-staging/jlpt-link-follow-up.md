# JLPT 官方来源链接核查

2026-12-05 · N2、N1 八批稿件各自定稿后完成复测。范围为项目 Markdown 中已登记的 `jlpt.jp` 链接，本文中的历史地址备份不重复计数。

## 访问结果

| 主机 | 引用处数 | 跟随重定向后的实测结果 |
| --- | ---: | --- |
| `www.jlpt.jp` | 38 | 200，`text/html`，9,148 字节，正文为维护页 |
| `jlpt.jp` | 1 | 同为维护页 |
| `ns.jlpt.jp` | 5 | 请求超时 |
| `ns2.jlpt.jp` | 1 | 请求超时 |
| `pop.jlpt.jp` | 5 | 域名解析失败或请求超时 |
| `ftp.jlpt.jp` | 2 | TLS 证书主机名校验失败 |

52 处引用对应 37 个独立请求。同一 PDF 的多个 `#page` 共用一次下载，题目仍按各自页码核对。13 处旧主机引用的同路径 `www` 版也返回维护页，`samplequestions` 版未取得文件。上述结果反映本次可达性，旧主机是否永久停用尚无证据。

国际交流基金公告称，2026-11-25 在 JLPT 官网发现第三方未经授权访问的迹象，官网暂时关闭，待确认安全后恢复。12 月 1 日更新的公告未给出恢复日期。12 月 5 日再查时，官方问题集目录仍跳转到维护页。 [国际交流基金公告](https://www.jpf.go.jp/j/information/2026/notice_jlpt20261127.html)

本轮从 JLPT 官方域名下的公开索引复核了下表的题面与正答。可直接打开的主办方刊行物目录确认两册的出版和选题来源。教学参照分别用来核读音、词义、接续或用法。入库时，样题出现记录仍按册次、题号和角色引用。 [国际交流基金刊行物目录](https://www.jpf.go.jp/j/publish/japanese/index.html) · [JEES 试题 FAQ](https://info.jees-jlpt.jp/faq/test_papers.html)

JLPT 主站上的其余引用包括题型说明、FAQ、问题集目录及 N2、N3 的其他原题、正答和听解脚本。两份证据文档分别标注了主站的访问状态。本轮逐题回查范围见下表。 [N2／N1 样本依据](n2-n1-evidence.md) · [N3 样本依据](n3/evidence.md)

## 受影响的原卷定位和教学依据

以下地址为历史定位。页码注明 PDF 页码和卷内页码，供原文件恢复后回查。

### N2 2018

| 历史定位 | 核到的考法或正答 |
| --- | --- |
| `https://ns.jlpt.jp/samples/sample2018/pdf/N2G.pdf#page=1` | 文法大题 7，第 33–38 题，卷内第 8 页。涉及「〜かける」、连体修饰小句主语「の」、「において」「そのうち」「〜た以上」「お越しになる」。同卷第 3 页（卷内第 10 页）第 45–46 题有「〜上で」「〜て以来」。 |
| `https://ns.jlpt.jp/samples/sample2018/pdf/N2answer.pdf#page=1` | 正答表。第 33–38 题依次为 1、1、2、3、1、4。第 45–46 题星位依次为 3、4。 |

- 第 33–35 题可分别核接动词连用形的「かける」、连体小句的主语标记「の」，以及「において」用于讨论领域的用法。 [《デジタル大辞泉》「掛ける」义项 32](https://kotobank.jp/word/%E6%8E%9B%E3%81%91%E3%82%8B-461286) · [龙谷大学机构库论文例（1）](https://opac.ryukoku.ac.jp/iwjs0005opc/bdyview.do?bodyid=BD00003553&elmid=Body&fname=KJ00004859780.pdf#page=1) · [国际交流基金「において」解说 C](https://www.kyozai.jpf.go.jp/kyozai/material/BMA00052/ja/render.do)
- 第 36–38 题可核过些时候的「そのうち」、以既定事实为前提的「以上」，以及「お越し」表示来访或前往的尊敬用法。 [《精選版 日本国語大辞典》「其内」义项 1](https://kotobank.jp/word/%E5%85%B6%E5%86%85-2057483) · [《デジタル大辞泉》「以上」义项 5](https://kotobank.jp/word/%E4%BB%A5%E4%B8%8A-432324) · [《デジタル大辞泉》「御越し」](https://kotobank.jp/word/%E5%BE%A1%E8%B6%8A%E3%81%97-452003)
- 第 45–46 题可分别核辞书形接「上で」和以既往动作为起点的「～て以来」。 [国际交流基金「上で」例 10](https://www.kyozai.jpf.go.jp/kyozai/material/BMA00061/ja/render.do) · [国际交流基金「て以来」第 3 节](https://www.jpf.go.jp/j/project/japanese/teach/tsushin/grammar/201606.html)

### N2 2012

| 历史定位 | 核到的考法或正答 |
| --- | --- |
| `https://ns.jlpt.jp/samples/sample2012/pdf/N2G.pdf#page=1` | 文法大题 7，卷内第 7 页。第 34、37、38、39 题涉及「〜た末に」「〜てまいる」「むしろ」「〜ているだろう」。[样题复现安排](n2-n1-sample-follow-up.md) 也曾直接引用这页。 |
| `https://ns.jlpt.jp/samples/sample2012/pdf/N2answer.pdf#page=1` | 正答表。第 34、37、38、39 题依次为 2、1、3、3。表也用于对读同册词汇题。 |

- 第 34、38 题可核「末に」引出经历后的结果，以及「むしろ」在比较中表示后一项更合适。 [《デジタル大辞泉》「末」义项 5](https://kotobank.jp/word/%E6%9C%AB-136437) · [《デジタル大辞泉》「寧ろ」](https://kotobank.jp/word/%E5%AF%A7%E3%82%8D-641639)
- 第 37 题为说话人郑重地说明自己已经回来。文化厅说明「参る」可作表示移动的谦让语 II。第 39 题可分别核对「～ている」的结果状态和「だろう」的推测。 [文化厅《敬語の指針》第 19 页](https://www.bunka.go.jp/seisaku/bunkashingikai/sokai/sokai_6/pdf/keigo_tousin.pdf#page=21) · [国际交流基金教材第 2.1、3.1 节](https://www.jpf.go.jp/j/project/japanese/teach/tsushin/language/202301.html)

### N1 2018

| 历史定位 | 核到的考法或正答 |
| --- | --- |
| `https://pop.jlpt.jp/samples/sample2018/pdf/N1V.pdf#page=3` | 词汇大题 1，第 1–6 题，卷内第 1 页。考「人脈」「賢い」「顕著」「多岐」「廃れる」「相場」的读音，正答依次为 1、2、3、1、4、2。 |
| `https://ns2.jlpt.jp/samples/sample2018/pdf/N1V.pdf#page=3` | 同页另一个旧域名。[N1 M01 V20](n1/draft/m01/vocabulary.md#出题核对) 引用第 5 题的「廃れて」，据此将「廃れる」的读音列为优先。 |
| `https://pop.jlpt.jp/samples/sample2018/pdf/N1G.pdf#page=1` | 文法大题 5，第 26–31 题，卷内第 6 页。涉及「をよそに」「V 连用形＋もしないで」「もっとも」「ておいでになる」「に越したことはない」「N＋次第では」。正答依次为 4、2、3、1、3、3。 |
| `https://pop.jlpt.jp/samples/sample2018/pdf/N1G.pdf#page=3` | 文法大题 6，第 36–37 题，卷内第 8 页。句序包含「ことに由来する」「気づかせてくれる」，星位依次为 2、1。 |

- 词汇读音和义项可复核小学馆《デジタル大辞泉》。「廃れる」可指习惯等逐渐不再流行。 [人脈](https://kotobank.jp/word/人脈-539041) · [賢い](https://kotobank.jp/word/賢い-462027) · [顕著](https://kotobank.jp/word/顕著-492715) · [多岐](https://kotobank.jp/word/多岐-559584) · [廃れる](https://kotobank.jp/word/%E5%BB%83%E3%82%8C%E3%82%8B-542143) · [相場](https://kotobank.jp/word/相場-553034)
- 第 26–28 题可分别核「をよそに」的不顾情势、「もしないで」的实际用例和接续词「もっとも」的补充限制用法。 [国立国语研究所辞典「よそ」义项 3](https://mmsrv.ninjal.ac.jp/kamus/data/item3930.html) · [东洋大学机构库论文第 23 个 PDF 页面](https://toyo.repo.nii.ac.jp/record/5091/files/dialogos12_153-194_OCR.pdf#page=23) · [《デジタル大辞泉》「尤も」接续词义](https://kotobank.jp/word/尤も-645898)
- 第 29–31 题可核持续状态的尊敬用法、「に越したことはない」和条件义「次第では」。 [国际交流基金尊敬动词教材](https://www.kyozai.jpf.go.jp/kyozai/material/BMA00088/ja/render.do) · [《デジタル大辞泉》「越す」义项 5](https://kotobank.jp/word/越す-501659) · [《デジタル大辞泉》「次第」接尾词义](https://kotobank.jp/word/次第-73698) · [国土交通省「予約状況次第では」用例](https://www.mlit.go.jp/page/kanbo03_hy_000027.html)
- 第 36–37 题可分开查组成部分，包括小句名词化、「N に由来する」、使役和「てくれる」。 [国际交流基金「こと（1）」](https://www.jpf.go.jp/j/project/japanese/teach/tsushin/grammar/201112.html) · [《デジタル大辞泉》「由来」](https://kotobank.jp/word/由来-652383) · [国际交流基金使役教材](https://www.kyozai.jpf.go.jp/kyozai/material/BMA00031/ja/render.do) · [国际交流基金「Vてくれます」](https://www.kyozai.jpf.go.jp/kyozai/material/BTS00088/ja/render.do)

### N1 2012

| 历史定位 | 核到的考法或正答 |
| --- | --- |
| `https://ftp.jlpt.jp/samples/sample2012/pdf/N1V.pdf#page=3` | 词汇大题 1，第 1–6 题，卷内第 1 页。考「利益」「逃れる」「考慮」「遮る」「根拠」「肝心」的读音，正答依次为 3、1、2、2、3、4。 |

小学馆《デジタル大辞泉》可核六词的读音和义项。「利益」还可读作「りやく」，本题取收益义的「りえき」。 [利益](https://kotobank.jp/word/利益-149456) · [逃れる](https://kotobank.jp/word/逃れる-596692) · [考慮](https://kotobank.jp/word/考慮-497881) · [遮る](https://kotobank.jp/word/遮る-507344) · [根拠](https://kotobank.jp/word/根拠-505886) · [肝心](https://kotobank.jp/word/肝心-470293)

### N3 2018

| 历史定位 | 核到的考法或正答 |
| --- | --- |
| `https://pop.jlpt.jp/samples/sample2018/pdf/N3G.pdf#page=3` | 文法大题 1，第 5–7 题，卷内第 1 页。节庆举办的直接被动、店员的「お〜ください」和电话自报姓名的「申す」。正答依次为 4、2、3。[N3 语法稿](n3/draft/grammar.md#初稿补充的安排) 原来引用两处。 |
| `https://ftp.jlpt.jp/samples/sample2018/pdf/N3G.pdf#page=7` | 文法大题 2，第 18 题，卷内第 5 页。正确重组用到「ば〜ほど」和「ようになる」，星位为 3。 |

国际交流基金教材可核直接被动和「ようになる」的变化用法。文化厅列有「お～ください」的例句和「申す」的谦让语 II 说明。一桥大学机构库公开研究说明「ば～ほど」的比例关系，并对照中文「越～越～」。 [国际交流基金《受身文》](https://www.jpf.go.jp/j/project/japanese/teach/tsushin/grammar/201407.html) · [国际交流基金《よう（2）》第 5 节](https://www.jpf.go.jp/j/project/japanese/teach/tsushin/grammar/201310.html) · [文化厅《敬語の基本》](https://www.bunka.go.jp/seisaku/kokugo_nihongo/kokugo_shisaku/keigo/chapter2/detail.html) · [一桥大学机构库，第 131 个 PDF 页面](https://hit-u.repo.nii.ac.jp/record/2047889/files/lan020202100703.pdf#page=131)

## 国际交流基金教材库复测

下午曾返回 503 的三页本轮均返回 200，释义和例句正文可读，已审稿件可继续引用。 [「をはじめ」](https://www.kyozai.jpf.go.jp/kyozai/material/BMA00050/ja/render.do) · [「といっても」](https://www.kyozai.jpf.go.jp/kyozai/material/BMA00020/ja/render.do) · [「に限って／に限り／に限らず」](https://www.kyozai.jpf.go.jp/kyozai/material/BMA00059/ja/render.do)

## 下次复查

2027-01-05 10:00（北京时间）复查一次。先确认主办方公告和官方问题集目录，再抽查一份题卷与一份正答表。若官网仍关闭，记录当次结果，继续使用已补的教学参照。保留原卷定位供后续回查，内容整理照常推进。

## 原文件恢复后

复测官方问题集入口和上表原卷、正答表。跟随重定向后检查最终地址、MIME、`%PDF-` 文件头和正文，再核对册次、卷内页码、题号与正答。得到对应 PDF 后即可恢复稿件中的直达引用。
