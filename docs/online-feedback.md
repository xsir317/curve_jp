# Curve 线上反馈台账

## 操作方法

1. 每次处理反馈前，从 `master` 读取本页已提交的游标，用下面的命令在生产 Curve 容器里只读提取增量。`starter` 对应起步课，`formal` 对应 N5 至 N1 和统一复习。两张表各自用最后一条的 ID 和 UTC 提交时间定位，提取时在同一个 SQLite 读事务中核对游标。
2. 按 `reference` 逐条查看，先识别测试、发布验收探针及重复或无关内容，再判断能否定位有效问题。根据 `context` 里的题面、判分、版本及随报错附带的输入整理复现信息。旧反馈使用已有定位字段。有用的反馈登记北京时间、课次或题目、摘要、处理方式和状态。已有问题收到新反馈时，在原条目补上新编号和信息。测试和无关信息记入同步记录。导出原报文暂存在 `.local`，台账仅摘录定位和复现所需信息。
3. 本批全部登记后，用导出结果的 `cursor` 更新下方游标，并将游标和对应台账改动一起提交。提取失败或本批尚未登记完时沿用上次游标。若工具提示游标失效，先检查是否发生过数据库恢复或记录清理，再以两个 `null` 从头提取，按编号和提交时间对账后重建游标。

<!-- feedback-cursor {"starter":{"id":2,"reportedAt":"2026-12-08T03:21:03.891Z"},"formal":{"id":11,"reportedAt":"2026-12-08T04:53:57.739Z"}} -->

从仓库根目录运行 PowerShell。连接参数遵循 [Curve 文件传输](operations.md#curve-文件传输) 的已核验 SSH 连接。

```powershell
$ledger = Get-Content -Raw -Encoding UTF8 -LiteralPath docs/online-feedback.md
$checkpoint = [regex]::Match($ledger, '(?m)^<!-- feedback-cursor (.+) -->\r?$')
if (!$checkpoint.Success) { throw '反馈台账缺少游标' }
$cursor = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($checkpoint.Groups[1].Value))
$feedbackSsh = @('-i', "$env:USERPROFILE/.ssh/codex-new-server-20261113",
  '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12', '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=yes',
  '-o', "UserKnownHostsFile=$env:USERPROFILE/.ssh/codex-new-server-20261113.known_hosts")
$export = Get-Content -Raw -Encoding UTF8 -LiteralPath tools/export-content-issues.mjs |
  ssh @feedbackSsh 'root@154.21.200.170' "docker exec -i curve-production-web-1 node --input-type=module - /app-data/curve.sqlite $cursor"
if ($LASTEXITCODE -ne 0) { throw '线上反馈提取失败' }
$result = $export | ConvertFrom-Json -ErrorAction Stop
New-Item -ItemType Directory -Force -Path .local | Out-Null
$path = '.local/online-feedback-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.json'
$export | Set-Content -LiteralPath $path -Encoding UTF8
$result
```

### 处理方式和状态

| 处理方式 | 适用情况 |
| --- | --- |
| 可直接修复 | 能按既有约定复现的功能缺陷，或有已审稿、题源等证据的错字、词句、标点和判分问题。修改后记下提交与验收结果。 |
| 需讨论 | 功能或学习规则存在取舍，释义有分歧，或涉及发音、语调、音质。先记录疑点和可选处理，和发起人确认后实施。 |
| 待核实 | 还缺复现条件、材料或准确定位。补齐证据后更新处理方式。 |

状态使用「待核实」「待讨论」「待处理」「处理中」「已修复待上线」「已关闭」。每次推进更新进展与当前结论。线上问题在发布并验收后关闭，记录上线版本或验收链接。重复、测试或确认符合约定的反馈，写明原因后关闭。

## 问题台账

| 反馈编号 | 提交时间（北京时间） | 位置 | 反馈摘要 | 处理方式 | 状态 | 进展与结果 |
| --- | --- | --- | --- | --- | --- | --- |
| `starter:1` | 2026-12-08 00:30:24 | 起步课第 4 课，听写结果，`s.n5.m2.04.b` | 开发者验证线上反馈提交 | 测试 | 已关闭 | 生产读回成功，起步课报错可进入台账。 |
| `starter:2` | 2026-12-08 11:21:03 | 起步课第 4 课，句型替换，`s.n5.m2.04.practice`，步骤版本 30 | 希望练习时能看到原句，并在答错后保留已经输入的内容。学员曾因把「はじめまして。」一并抄入而多次答错。 | 复用对话原句，缺少合适原句时提供句型提示。 | 已修复并上线。 | 第 4 课只显示「私は学生です。」作为原句。同题答错后保留原文，可修改或用「×」清空。[原句与句型提示](#句型替换原句与提示) · [上线验收](operations.md#2026-12-08-起步课句型替换提示上线) |
| `formal:11` | 2026-12-08 12:53:57 | N3 第 1 课，`n3-m01-l01`，词汇「期間」产出题 `n3-c18796bfd9-03`，内容 r5 | 学完一个词就用该词填空，学员认为这样的出题安排不合理。 | 需讨论 | 待讨论 | 已核实，正式新课按词卡排列其配套题，这道填空复用了「期間」词卡例句。现场只有输入草稿 `kikan`，没有提交或判分结果。待讨论产出题是用于即时练习，还是在学过多个词后混排或留到复习。 [题源](reviews/2026-12-05-n3-r2-question-review.md) |

### 句型替换原句与提示

起步课每课一道替换题，共 34 道。25 道核心课中 23 道引用现有对话，9 道选修课中 8 道引用现有对话。独立的「句型替换」步骤只用于起步课。起步复习、正式课和常规期的其他产出练习使用各自的题型。

第 11、17、30 课分别提供数量词请求、正在进行的动作和礼貌请求的句型提示。教学包逐题验证引用和可用提示，原有题干、参考答案、录音和判分规则沿用。

后续讨论确认可以查看参考答案后完成课次，以免初学者停在此步。该操作记为未评分。 [交互约定](ui.md#39-起步期先听)

## 同步记录

| 日期（北京时间） | 读到的增量 | 登记结果 |
| --- | --- | --- |
| 2026-12-08 | 首次全量读取。起步课 1 条，正式课 6 条。 | 台账登记 `starter:1`。`formal:1` 至 `formal:6` 为 r15、r19 和解锁修复发布的验收探针，逐条核对后归入本条同步记录。用本次游标复查，增量为 0。 |
| 2026-12-08 | v19 上线后增量读取正式课 4 条。 | `formal:7` 至 `formal:10` 均为本次发布探针。两条卡片反馈记录了当前卡片与版本，两条练习反馈另保存了提交的读音和正确判分。没有新增待处理问题。 |
| 2026-12-08 11:22 | 起步课 1 条，正式课 0 条。 | `starter:2` 已登记为有效反馈，含两项独立诉求。 |
| 2026-12-08 12:55 | 起步课 0 条，正式课 1 条。 | `formal:11` 已登记为有效反馈，涉及 N3 词汇产出题的安排。 |
