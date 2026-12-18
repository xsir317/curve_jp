# N2、N1 文字内容包

## r20 语法与辨析题修订

以清单校验通过的 r19 完整 SQLite 为输入，使用首次提交 [r20 清单](manifest-r20.json) 的源码版本和 Node.js 24.22.1 重建。沿用 r19 的全量课次、正文和词汇增补，仅替换修订过的语法练习及其练习记录。

```text
node tools/build-advanced-grammar-revision.ts --baseline=<已校验的 r19 SQLite> --n3=<已校验的 N3 r7 目录> --db=<新的 SQLite 文件>
```

对照 r20 清单核验输出摘要、记录数及两级课次和课程版本。该版本包含题型变更，旧会话按原快照续学。 [逐题复核](../../docs/reviews/2026-12-18-n3-n1-grammar-review/README.md)

## r19 全量词汇增补开发包

r19 在 r18 基线上对账 3,591 条已审来源记录，编成 371 节短课、3,464 张词卡及 3,464 道练习。核心 1,113 张，选修 2,351 张；另有 99 条复用或合并、28 条排除。完整内容库共 23,738 条审定记录。语境读音题复用外审稿中的读音与语境，词义题以已审中文义项编排选项。 [r19 归档](advanced-reviewed-r19.sqlite.gz) · [完整清单](manifest-r19.json) · [开发验收](../../docs/development.md#n2-和-n1-文字课程本地验收)

重建时解包并校验 r18，使用仓库 Node.js 24 工具容器。构建器按各册处置表对账，保留基线课次、题目和学员续学所需兼容记录，重导同版本应返回 `inserted: 0`。

```powershell
docker compose run --rm --pull never --no-deps -T tools node tools/build-complete-advanced-electives.ts `
  --baseline=.local/advanced-n2-n1/development-r18.sqlite `
  --db=.local/advanced-n2-n1/development-r19-final.sqlite
```

## r18 选修词汇首批开发包

r18 在 r17 基线上增补 457 张已审选修词卡，按册内原次序编成 58 节短课。N2 新增 20 课、159 张卡，含 139 道读音题及 20 道词义题。N1 新增 38 课、298 张卡，含 254 道读音题及 44 道词义题。两级原有课卡与判分沿用基线。SQLite 共 9,882 条审定记录。 [r18 归档](advanced-reviewed-r18.sqlite.gz) · [r18 清单](manifest-r18.json) · [压缩包摘要](../SHA256SUMS) · [开发验收](../../docs/development.md#n2-和-n1-文字课程本地验收)

重建时先按下文校验并解包 r17，再用项目 Node.js 24 环境构建到新路径。生成清单中的课程版本、记录数及 SQLite SHA-256 可与 r18 清单对照。重复写入同一版本应返回 `inserted: 0`。

```powershell
docker compose run --rm --pull never --no-deps -T tools node tools/build-advanced-electives.ts `
  --baseline=.local/<r17 解包目录>/advanced-reviewed-r17.sqlite `
  --db=.local/advanced-n2-n1/development-r18.sqlite
```

## r17 学员文案修订候选

r17 在 r16 基础上把「思い込む」的词性更新为「动词（五段・他动词）」。8,054 条记录中仅该知识点的 `usage` 有变化，课程版本、课卡和 2,152 道题均与 r16 一致。候选待外审复核。 [r17 归档](advanced-reviewed-r17.sqlite.gz) · [r17 清单](manifest-r17.json) · [压缩包摘要](../SHA256SUMS) · [差异复核答复](../../docs/reviews/2026-12-07-n2-electives-01-03-recheck-response.md)

## r16 学员文案修订候选

r16 以已上线的 r15 为基线，修订 10 处源稿文案。8,054 条记录中有 23 条变化，涉及 10 条卡片讲解、10 条讲解记录、1 条语法义项及两级课程版本记录。150 课、1,602 张卡和 2,152 道题均通过隔离验收，r15 与 r16 双向续学和读音题判分通过。候选待外审复核。 [r16 归档](advanced-reviewed-r16.sqlite.gz) · [r16 清单](manifest-r16.json) · [压缩包摘要](../SHA256SUMS) · [差异复审答复](../../docs/reviews/2026-12-07-n1-n2-copy-review-response.md)

## r15 读音练习开发候选

r15 候选沿用 r14 的 150 课、1,602 张教学卡和 1,228 道原有题目。按已审的词义、读法和汉字例词派生 924 道假名输入题。N2 新增 316 道词汇题和 68 道汉字题，合计 912 道题。N1 新增 441 道词汇题和 99 道汉字题，合计 1,240 道题。已有本级强证据读音题的知识点沿用原题。纯假名词和低优先词沿用原来的出题安排。该包供开发验收。 [r15 候选归档](advanced-reviewed-r15-candidate.sqlite.gz) · [候选清单](manifest-r15-candidate.json) · [压缩包摘要](../SHA256SUMS)

候选库为每道派生题登记原教学卡的源稿行号、外审回执和固定模板派生说明。原回执覆盖词义、读法与例词。独立复核代理逐题核对了派生题与源卡身份、接受读法和题面是否露出答案，通读了 167 组新增汉字题的字音与整词，以及 4 条从原词义里去掉编写语的提示。正常学习流程完成了 150 课、2,152 道题的投放和判分。已验证 r13 开题后切换至候选仍按原会话判分，以及候选已开读音题切回 r14 后仍可答题。 [开发验收](../../docs/development.md#n2-和-n1-文字课程本地验收)

2026-12-07 经发起人确认，同一摘要的 r15 内容库进入邀请试用。归档文件名沿用构建时的候选名称。 [上线记录](../../docs/operations.md#2026-12-07-邀请试用反馈与-n2n1-读音题上线)

## r14 中文选项修订

r14 修订四道题的中文选项，保留日文题干和正确选项的位置。构建时对照 r13 的题目与判分规则，保存已开课会话需要的旧选项文字。 [r14 内容包](advanced-reviewed-r14.sqlite.gz) · [r14 清单](manifest-r14.json) · [压缩包摘要](../SHA256SUMS)

## r13 学员讲解复核

r13 清理了 N1 讲解中遗漏的真题定位与稿本备注，并补充 N2「V辞书形＋上で」与「〜た上で」的用法辨析。共 150 课、1,602 张卡和 1,228 道题，构建时与 r12 对照课程结构、选项和判分。 [r13 内容包](advanced-reviewed-r13.sqlite.gz) · [r13 清单](manifest-r13.json) · [压缩包摘要](../SHA256SUMS)

## r12 学员文案修订

r12 沿用 r11 的 150 课、1,602 张卡和 1,228 道题。在讲解、题面及反馈中用具体日语表达或材料位置代替编辑编号。构建时用已校验的 r11 对照课程结构、选项和判分，并登记可接续的课程版本。 [r12 内容包](advanced-reviewed-r12.sqlite.gz) · [r12 清单](manifest-r12.json) · [压缩包摘要](../SHA256SUMS) · [开发验收](../../docs/development.md#n2-和-n1-文字课程本地验收)

## r11 正式文字包

r11 收录 N1 词汇第 01–16 册、汉字第 01–07 册与一题重组，合计 93 课、921 张卡、700 道题。N2 收录词汇第 01–09 册、汉字第 01–02 册与三道补题，合计 57 课、681 张卡、528 道题。四题均通过差异复审并保留逐题出处，原有课次、卡和题号沿用 r10。 [r11 清单](manifest-r11.json) · [补题差异复审](../../docs/reviews/2026-12-06-n1-n2-r10-supplement-review.md)

`advanced-reviewed-r11.sqlite.gz` 共 1,632,723 字节，解压得到 9,318,400 字节的独立教学库，含 7,130 条审定记录。两级共 150 课、1,228 道题，解包、SQLite 完整性、外键、逐题判分和重复导入均已实测。 [r11 教学库归档](advanced-reviewed-r11.sqlite.gz) · [压缩包摘要](../SHA256SUMS) · [开发验收](../../docs/development.md#n2-和-n1-文字课程本地验收)

## 开发版本记录

开发验收版 r1 采用 N2、N1 各八个已审定稿模块。课程、知识点、例句、短文和题目从仓库稿件重建，SQLite 记录带有源文件行号和外审回执。候选册供逐册盘点，新增教学稿在外审定稿后进入后续版本。 [N2 盘点](../../docs/content-staging/n2/coverage-review.md) · [N1 盘点](../../docs/content-staging/n1/coverage-review.md) · [r1 清单](manifest-development-r1.json)

开发验收版 r2 收录 N2 词汇第 01–03 册定稿，N2 合计 33 课、517 张卡、428 题，N1 仍使用 24 课、459 张卡、411 题的原版本。三册稿本和差异复审回执的校验摘要在入库登记中保存。 [r2 清单](manifest-development-r2.json) · [增补入库登记](../../docs/content-staging/n2/supplements/approved.json)

开发验收版 r3 收录已审的 N2 词汇第 04–09 册和汉字第 01 册。N2 合计 54 课、663 张卡、513 题。N1 使用 24 课、459 张卡、411 题的同一课程版本。七册的定稿与回执摘要均已登记。 [r3 清单](manifest-development-r3.json) · [增补入库登记](../../docs/content-staging/n2/supplements/approved.json)

开发验收版 r4 追加已审的 N2 汉字第 02 册。N2 合计 57 课、681 张卡、525 题，N1 合计 24 课、459 张卡、411 题。 [r4 清单](manifest-development-r4.json) · [第 02 册外审](../../docs/reviews/2026-12-06-n2-kanji-02-review.md)

开发验收版 r5 追加已审 N1 词汇第 01–04 册。N1 合计 36 课、543 张卡、467 题，N2 沿用 r4 课程版本。 [r5 清单](manifest-development-r5.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [01–04 册差异复审](../../docs/reviews/2026-12-06-n1-vocab-01-04-recheck.md)

开发验收版 r6 追加已审 N1 词汇第 05–08 册。N1 合计 48 课、627 张卡、519 题，N2 沿用 r4 课程版本。重建历史验收包使用该版本对应的 Git 提交和当时的增补登记。 [r6 清单](manifest-development-r6.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [05–08 册差异复审](../../docs/reviews/2026-12-06-n1-vocab-05-08-recheck.md)

开发验收版 r7 追加已审 N1 词汇第 09–12 册。N1 合计 60 课、711 张卡、567 题，N2 沿用 r4 课程版本。四册登记绑定差异复审回执与统一册首版本后的稿本。 [r7 清单](manifest-development-r7.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [09–12 册差异复审](../../docs/reviews/2026-12-06-n1-vocab-09-12-recheck.md)

开发验收版 r8 追加已审 N1 词汇第 13–16 册。N1 合计 72 课、795 张卡、615 题，N2 沿用 r4 课程版本。四册登记绑定差异复审回执及 v0.2 稿。 [r8 清单](manifest-development-r8.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [13–16 册差异复审](../../docs/reviews/2026-12-06-n1-vocab-13-16-recheck.md)

开发验收版 r9 追加已审 N1 汉字第 01–02 册。N1 合计 78 课、831 张卡、639 题，N2 沿用 r4 课程版本。 [r9 清单](manifest-development-r9.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [汉字 01–02 册差异复审](../../docs/reviews/2026-12-06-n1-kanji-01-02-recheck.md)

开发验收版 r10 追加已审 N1 汉字第 03–07 册的 15 课、90 个认读目标和 60 道题。N1 合计 93 课、921 张卡、699 题，N2 沿用 r4 课程版本，共 57 课、681 张卡、525 题。 [r10 清单](manifest-development-r10.json) · [N1 增补入库登记](../../docs/content-staging/n1/supplements/approved.json) · [03–04 册差异复审](../../docs/reviews/2026-12-06-n1-kanji-03-04-recheck.md) · [05–07 册差异复审](../../docs/reviews/2026-12-06-n1-kanji-05-07-recheck.md)

## r10 已审内容基线

归档 `advanced-reviewed-r10.sqlite.gz` 大小为 1,630,737 字节，解压得到 9,302,016 字节的独立文字教学库，共 7,126 条记录。压缩包和解包后的 SHA-256 分别登记在归档指纹表与开发版清单。四道补题在 r11 编入。 [r10 归档](advanced-reviewed-r10.sqlite.gz) · [压缩包摘要](../SHA256SUMS) · [SQLite 摘要](manifest-development-r10.json) · [全量外审答复](../../docs/reviews/2026-12-06-n1-n2-r10-full-acceptance-response.md)

## 解包与校验

在仓库根目录用 Python 标准库复算两级 SHA-256，将内容包解压到新路径，并检查题型、SQLite 完整性、外键和记录总数。将脚本中的 `version` 改成目标版本即可恢复 `r19`、`r18`、`r17`、`r16`、`r15-candidate`、`r14`、`r13`、`r12`、`r11` 或 `r10`。

```powershell
@'
from collections import Counter
from contextlib import closing
from hashlib import sha256
from pathlib import Path
from tempfile import mkdtemp
import gzip
import json
import sqlite3

base = Path("content-archive")
version = "r19"
with_reading_practice = version in {"r15-candidate", "r16", "r17", "r18", "r19"}
current = with_reading_practice or version in {"r11", "r12", "r13", "r14"}
archive = f"advanced/advanced-reviewed-{version}.sqlite.gz"
hashes = dict(line.split("  ", 1)[::-1] for line in (base / "SHA256SUMS").read_text().splitlines())
compressed = (base / archive).read_bytes()
assert sha256(compressed).hexdigest() == hashes[archive]
manifest_file = f"manifest-{version}.json" if current else "manifest-development-r10.json"
manifest = json.loads((base / "advanced" / manifest_file).read_text())
raw = gzip.decompress(compressed)
assert sha256(raw).hexdigest() == manifest["sha256"]
Path(".local").mkdir(exist_ok=True)
target = Path(mkdtemp(prefix=f"advanced-{version}-", dir=".local")) / f"advanced-reviewed-{version}.sqlite"
target.write_bytes(raw)
with closing(sqlite3.connect(target.resolve().as_uri() + "?mode=ro", uri=True)) as db:
    assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
    assert db.execute("PRAGMA foreign_key_check").fetchall() == []
    assert db.execute("SELECT count(*) FROM reviewed_content_records").fetchone() == (manifest["records"],)
    courses = db.execute("SELECT id, payload FROM reviewed_content_records WHERE kind='course' ORDER BY id")
    expected = {
        "n1": {"choice": 601, "text": 48 if current else 47, "reading": 591 if with_reading_practice else 51},
        "n2": {"choice": 435 if current else 433, "text": 70 if current else 69,
               "reading": 407 if with_reading_practice else 23},
    }
    if version == "r18":
        expected = {
            "n1": {"choice": 645, "text": 48, "reading": 845},
            "n2": {"choice": 455, "text": 70, "reading": 546},
        }
    if version == "r19":
        expected = {
            "n1": {"choice": 2409, "text": 48, "reading": 1285},
            "n2": {"choice": 1245, "text": 70, "reading": 1016},
        }
    actual = {}
    for level, payload in courses:
        course = json.loads(payload)["content"]
        actual[level] = dict(Counter(question["kind"] for module in course["modules"]
            for lesson in module["lessons"] for question in lesson["questions"]))
    assert actual == expected
    print(target, actual)
'@ | python -
```

## 从定稿重建与署名

重建使用 Linux Node.js 24.22.1、N3 r5 正式文字包、N4 已审课表和仓库的 N5 词汇源稿。N4 课表文件的 SHA-256 为 `39b26a314d9f61e073e8218245462b2416688d80d19ffbd72863ecf26dcf10ce`。重建后比较生成的批次、课程版本、记录数和 SQLite SHA-256。 [N3 r5 清单](../n3/manifest-r5.json) · [N4 材料恢复](../README.md#重建-n4-素材暂存包) · [构建、挂载及验收](../../docs/development.md#n2-和-n1-文字课程本地验收)

重建 r14 时先解包 r13，在构建命令的 `--copy-from` 指定解包路径。该参数生成供已开课学员续学时使用的兼容记录。重建 r13 和 r12 时对应的基线分别为 r12 和 r11。

重建 r16 时先校验并解包已上线的 `r15-candidate`，用下面相同的 N3、N4 输入。将基线选项改为 `--reading-practice-copy-from=<r15 SQLite 路径>`，并将 `--db` 指向新的 r16 文件。构建器检查沿用原课次、题目结构、选项和判分，并保留旧课的选项登记。重建历史版本时使用相应版本的定稿源树。

重建 r17 使用同样的 N3、N4 输入，`--reading-practice-copy-from` 指向校验并解包的 r16 SQLite，`--db` 指向新的 r17 文件。

重建 r15 候选时，先按上节校验并解包 r14，将输出的 SQLite 路径传给 `--reading-practice-from`。构建器核对基线中的课程结构和原题，派生新题并沿用基线的旧选项兼容记录。下面的 `--db` 需使用新路径，生成的清单应与 [r15 候选清单](manifest-r15-candidate.json) 一致。

```powershell
$advancedR14Path = '.local/<r14 解包目录>/advanced-reviewed-r14.sqlite'
docker compose run --rm --pull never --no-deps -T tools node tools/build-advanced-courses.ts `
  --db=.local/advanced-n2-n1/development-r15-candidate.sqlite `
  --n3=.local/n3-r5-delivery `
  --n4=.local/n4-reviewed-media-2026-12-04/course.json `
  --reading-practice-from=$advancedR14Path
```

来源参考 OpenJLPT 0.3.0 固定快照，署名 OpenJLPT 贡献者、Jonathan Waller 和 EDRDG。Curve 对来源索引做了教学分核、中文讲解和课次编排，练习及材料由项目编写。派生索引随附 CC BY-SA 4.0 许可和来源记录。 [来源版本与许可](../../docs/content-staging/n2-n1-review.md#来源版本与许可) · [上游署名](https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/NOTICE.md) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
