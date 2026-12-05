# JLPT 官方来源链接待查清单

2026-12-05 登记 · **本批内容全部处理完后再单独核查**。在此之前不改动任何已定稿稿件和共享证据文档里的链接。

## 现状（2026-12-05 16:55 实测）

| 主机 | 条数 | 实测结果 |
| --- | ---: | --- |
| `ns.jlpt.jp` | 5 | 连接失败（HTTP 000，DNS／连接不可达） |
| `pop.jlpt.jp` | 4 | 连接失败（HTTP 000） |
| `ftp.jlpt.jp` | 2 | 连接失败（HTTP 000） |
| `ns2.jlpt.jp` | 1 | 连接失败（HTTP 000） |
| `www.jlpt.jp` | 39 | **302 跳转到 `maintenance.html`**，最终 200、`text/html`、9,148 字节，正文是站点维护公告 |
| `jlpt.jp` | 1 | 同上，302 跳转到 `maintenance.html` |

全库 `docs/` 与 `README.md` 共 52 条 `jlpt.jp` 链接。结论有两层：

1. **13 条指向已下线主机**（`ns`／`ns2`／`pop`／`ftp`），即使站点恢复也不会自动可用，需要替换。
2. **其余 39 条并非写错**，是主办方整站维护期间统一跳转。恢复后应能直接访问，**不要因为当前的 302 就替换掉**。

之前曾按「换成 `www.jlpt.jp` 同路径已返回 200」判断可替换，事后核对正文才发现返回的是维护公告 HTML 而非 PDF。**HTTP 200 不等于内容有效**，核验链接必须看 MIME、文件头和实际正文；PDF 应为 `application/pdf`、文件头 `%PDF-`。

## 13 条待替换链接

| 文件 | 行 | 链接 | 用途 |
| --- | ---: | --- | --- |
| [n2-n1-evidence.md](n2-n1-evidence.md) | 66 | `https://ns.jlpt.jp/samples/sample2018/pdf/N2G.pdf#page=1` | `[n2-18-g]` 2018 N2 语法卷 |
| 同上 | 68 | `https://ns.jlpt.jp/samples/sample2018/pdf/N2answer.pdf#page=1` | `[n2-18-a]` 2018 N2 正答表 |
| 同上 | 70 | `https://ns.jlpt.jp/samples/sample2012/pdf/N2G.pdf#page=1` | `[n2-12-g]` 2012 N2 语法卷 |
| 同上 | 71 | `https://ns.jlpt.jp/samples/sample2012/pdf/N2answer.pdf#page=1` | `[n2-12-a]` 2012 N2 正答表 |
| 同上 | 72 | `https://pop.jlpt.jp/samples/sample2018/pdf/N1V.pdf#page=3` | `[n1-18-v]` 2018 N1 词汇卷 |
| 同上 | 73 | `https://pop.jlpt.jp/samples/sample2018/pdf/N1G.pdf#page=1` | `[n1-18-g]` 2018 N1 语法卷 |
| 同上 | 74 | `https://pop.jlpt.jp/samples/sample2018/pdf/N1G.pdf#page=3` | `[n1-18-order]` 2018 N1 句序题 |
| 同上 | 76 | `https://ftp.jlpt.jp/samples/sample2012/pdf/N1V.pdf#page=3` | `[n1-12-v]` 2012 N1 词汇卷 |
| [n2-n1-sample-follow-up.md](n2-n1-sample-follow-up.md) | 24 | `https://ns.jlpt.jp/samples/sample2012/pdf/N2G.pdf#page=1` | 2012 N2 语法 7-37「〜てまいる」出处 |
| [n3/draft/grammar.md](n3/draft/grammar.md) | 198 | `https://pop.jlpt.jp/samples/sample2018/pdf/N3G.pdf#page=3` | 2018 N3 官方问题集直接被动 |
| 同上 | 199 | `https://pop.jlpt.jp/samples/sample2018/pdf/N3G.pdf#page=3` | 同上（第二处引用） |
| 同上 | 199 | `https://ftp.jlpt.jp/samples/sample2018/pdf/N3G.pdf#page=7` | 2018 N3 官方问题集句序题 |
| [n1/draft/m01/vocabulary.md](n1/draft/m01/vocabulary.md) | 45 | `https://ns2.jlpt.jp/samples/sample2018/pdf/N1V.pdf#page=3` | 2018 官方问题集词汇页 |

行号按 2026-12-05 的 `master`（`fd017be`）记录，稿件变动后需重新定位。

## 处理原则

- **不死磕这几个链接。** 官方样题只是出题风格的参照，不是教学内容的唯一依据。别的权威公开资料只要能把语法、词义和接续讲清楚，就可以作为来源，不必等官方站点恢复。
- **无法确认内容正确时保持原样。** 不做「看起来等价」的替换，避免把未核实的地址写进已定稿内容。
- 恢复后替换时，逐条核对：文件头为 `%PDF-`、页码与摘记一致、正答表与登记的题号对得上。

## 已验证可用的替代来源

以下来源在本轮各批外审中已实际抓页核对过，可优先选用。

| 来源 | 用途 |
| --- | --- |
| 文化厅《敬语的指针》 | 敬语分类与具体用例，含逐条文本片段 |
| コトバンク（数字大辞泉等） | 词义、接续说明、表记互参 |
| JMdict（EDRDG） | 义项、词性、接续标记、异写互参 |
| 国立国语研究所（NINJAL） | 语料词频、词条用例 |
| 国会会议录 `kokkai.ndl.go.jp` | 真实书面用例，可用页面内 `#sNN` 锚点定位发言 |
| 地方政府公开页面与议会会议录 | 通知、公告、议程等实用文体用例 |
| 日本语教育学会、筑波大学公开 PDF | 语法研究与教学用例（用 `.local/pdfobj.cjs` 解文本） |
| 国际交流基金教材库 `jpf.go.jp` | 真实教材例句。**2026-12-05 教材库整体维护，BMA00050／BMA00020／BMA00059 均 503**，属站点暂时不可用，非链接写错 |

## 何时处理

N2、N1 当前批次全部定稿并合回 `master` 之后，单独安排一次链接核查。届时先重测主机可达性，再决定「等官方恢复」还是「改用替代来源」。

## 核验方法备忘

- 状态码只看 `curl -w '%{http_code}'` 会误判，必须加 `-L` 看最终落点 `%{url_effective}`、`%{content_type}`、`%{size_download}`。
- 站点维护期间任何 URL 都可能返回 200 但正文是维护页。
- 单个加密 PDF 不值得自写解密；换公开可核的来源更快。
