# N3 正式文字包归档

r1 的 [正式清单](manifest-r1.json)记录课程、审核批次、SQLite 和[署名文件](NOTICE.md)的 SHA-256。包内有 41 个模块、204 课、2,213 张教学卡和 2,313 道文字练习。逐条复核留在 [N3 文稿](../../docs/content-staging/n3/README.md#复核状态)，内容库也记录条目对应的文稿和行号。

恢复 r1 时使用首次提交 `content-archive/n3/manifest-r1.json` 的源码版本。构建使用 `linux/amd64` 的 Node.js 24.22.1 和 SQLite 3.53.4，以下命令指定已验收的 Node 镜像摘要。先按[本地开发文档](../../docs/development.md#安装与校验)安装该版本的依赖，再将包生成到新目录。

```powershell
$n3Restore = ".local/n3-r1-restore-$([guid]::NewGuid().ToString('N'))"
@'
services:
  tools:
    image: node@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205
    platform: linux/amd64
'@ | docker compose -f compose.yaml -f - run --rm -T tools node tools/build-n3-course.ts "--package=$n3Restore"
if ($LASTEXITCODE -ne 0) { throw 'N3 r1 重建失败' }
$archive = Get-Content -Raw -LiteralPath 'content-archive/n3/manifest-r1.json' | ConvertFrom-Json
$restored = Get-Content -Raw -LiteralPath "$n3Restore/manifest.json" | ConvertFrom-Json
if ($restored.version -ne $archive.version -or $restored.batchVersion -ne $archive.batchVersion) {
  throw 'N3 r1 课程或审核批次不符'
}
foreach ($entry in @($archive.sqlite, $archive.attribution)) {
  $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath "$n3Restore/$($entry.path)").Hash
  if ($hash -ne $entry.sha256) { throw "N3 r1 文件摘要不符 $($entry.path)" }
}
```

内容包按版本整目录只读挂载。切换和回退步骤见[独立内容发布](../../docs/release.md#独立内容发布)。学员数据另由应用数据卷保存。

### r1 掌握证据排除清单

[排除清单](../../src/content/n3-r1-evidence-exclusions.json)从上述已校验内容包提取 1,450 道在题干中同时给出汉字和读音的直接知义题。学习事件、选项以及已有证据原样导出。计算掌握与到期复习时按 `n3-study`、r1 课程版本和题号匹配清单，旧事件没有独立题号时读取 `n3-study:<题号>` 的上下文。同样属于 r1 的合格题及后来版本的同编号题仍按各自证据计算。

重建时给生成工具一个新输出路径，再将内容与仓库清单比对。该工具直接复用正式包摘要校验与复习题资格规则。

```powershell
docker compose run --rm -T tools node tools/export-n3-r1-evidence-exclusions.ts .local/n3-r1 .local/n3-r1-evidence-exclusions.rebuilt.json
```

## r2 词汇题型整改

r2 的 [正式清单](manifest-r2.json)记录本轮候选版本及文件摘要。使用下方命令在 r2 清单与构建器同在的源码版本重建，核对生成的整个清单以及其中两个文件的 SHA-256。在 Linux amd64、Node.js 24.22.1 和 SQLite 3.53.4 构建，沿用 r1 固定的 Node 镜像摘要。验收和外部复核稿见 [N3 题型整改](../../docs/reviews/2026-12-05-formal-questions.md)。

```powershell
$n3Restore = ".local/n3-r2-restore-$([guid]::NewGuid().ToString('N'))"
@'
services:
  tools:
    image: node@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205
'@ | docker compose -f compose.yaml -f - run --rm -T tools node tools/build-n3-course.ts "--package=$n3Restore"
```

先在支持动态备选项的候选程序上验收 r2。保留 r1 目录，退回 r2 之前的程序时同时恢复 r1 挂载，供该程序按原内容格式读取。已排课的判分、选项和续学断点由会话快照固定。

## r3 外部复核候选

[候选清单](manifest-r3-candidate.json)固定第二轮送审的题库版本及文件摘要。复核 855 道，853 道通过，「誠に」的两道题需确认来源与既有标识的关系。 [r3 外部复核结论](../../docs/reviews/2026-12-05-n3-r3-question-review.md#复查汇总2026-12-05)

在首次提交 `manifest-r3-candidate.json` 所在的源码版本重建，沿用 r1 的 Linux amd64 和固定 Node 镜像。使用 r1 重建命令，将 `--package` 指向本次新建的目录，并用 r3 候选清单核对整个 `manifest.json`、SQLite 和署名文件。 [跨版本验收与复核导出](../../docs/development.md#n3-题库修订验收与复核导出)

### 誠に的来源编号和学习标识

本地增补来源号为 `66f0a4d12b`，r3 起两题使用 `n3-66f0a4d12b-01`（知义）和 `n3-66f0a4d12b-02`（读音）。该来源只映射到原课次 `n3-m07-l02` 中的这张词卡。

| 记录 | 继续使用的标识 |
| --- | --- |
| 知识点，用于历史作答和按维度复习 | `w.n3.n3-local-makoto` |
| 词卡，用于首次接触和复习候选 | `card.n3.n3-local-makoto` |
| 讲解，仍由同一知识点和词卡引用 | `exp.n3.n3-local-makoto` |
| 例句，仍由同一讲解和词卡引用 | `s.n3.n3-local-makoto.1` |

这四个标识作为已发布记录的稳定引用。改动知识点或词卡标识会让历史作答、复习状态和首次接触事件无法对应新题。改动讲解、例句编号会破坏旧内容快照内的引用。r2 已排课次继续按快照里的原题号 `n3-n3-local-makoto-01/02` 判分，原始作答保留原版本，新排题仍计入同一个知识点。影响范围为这一张词卡和两道题。 [跨版本验收](../../docs/development.md#n3-题库修订验收与复核导出)

## r4 补审候选

[候选清单](manifest-r4-candidate.json)固定第二轮反馈后的补审版本。按 r3 的方式在本清单首次提交的源码版本重建。教学包的 `status=approved` 允许隔离生产模式加载。补审使用 r3 的已回填版本作基线，线上使用发布版 r2。 [r4 差异复核表](../../docs/reviews/2026-12-05-n3-r4-question-review.md)

## r5 交付包

[交付清单](manifest-r5.json)记录最终教学库、课程及批次摘要。第三轮外审核对 r4 的 375 道变动题全部通过，确认「誠に」的记录兼容。最后润色的 20 道题仅改作答反馈措辞。r4 和 r5 的 3,688 道题逐题对照，题目 ID、题面、选项、干扰项池、判分及全部课程和知识点引用一致。 [第三轮确认](../../docs/reviews/2026-12-05-n3-r4-question-review.md#复查汇总2026-12-05第三轮)

在首次提交 `manifest-r5.json` 的源码版本，用 r1 同一固定镜像重建到新的 `--package` 目录。核对完整清单、SQLite 和署名摘要。 [N3 内容包发布](../../docs/release.md#n3-文字课程包)
