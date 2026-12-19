# 教学音频归档

这里保留可以按字节恢复的教学录音和对应版本。发布时仍按[独立内容发布](../docs/release.md#独立内容发布)选择并挂载通过验收的内容包。学员资料和作答记录见[学员 SQLite 备份](../docs/operations.md#sqlite-备份与恢复)。

## 2026-12-19 本地全量候选

[全量清单](manifest-20261219.json)记录四套本地教学包，包含起步至 N1。这四套教学包已通过[生产验收](../docs/operations.md#2026-12-19-起步至-n1-习题与学习交互上线)。第 4、11、17 课保留首次试听版本，第 34 课采用 B 版「四月ついたちのよじはんに会います。」。[试听结论和合成输入](n5/starter-20261219/review.json)包含未采用版本的指纹与原因。第 34 课独立绑定编号 883，数量练习原音继续保留。

使用首次提交清单的源码及项目 tools 容器（Node.js 24.22.1）。按下文恢复 r8 和 N4 素材包，并解压[高级课 r19](advanced/README.md#r19-全量词汇增补开发包)。容器变量 `R8_DIR`、`R19_DB` 分别填 r8 目录和 r19 文件，路径均相对仓库根目录。先新建输出目录 `.local/course-20261219`，将 N4 素材包复制为其下的 `n4`，以下命令在容器中运行。中间目录 n5-stage 不用于挂载。

```sh
set -eu
out=.local/course-20261219
node tools/build-n5-starter-revision.mjs "${R8_DIR:?}" "$out/n5-stage" "$out/n5"
node tools/build-n4-course.ts --media="$out/n4"
node tools/build-n3-course.ts --package="$out/n3"
node tools/build-advanced-grammar-revision.ts --baseline="${R19_DB:?}" --n3="$out/n3" --db="$out/advanced.sqlite"
node tools/check-reviewed-packages.mjs "$out"
```

核对清单中的四个数据库摘要、N4 course.json 摘要及各包录音指纹。高级课重建由 r19 恢复完整课程，叠加既有语法修订和本轮 450 道定稿题。验证范围见[定稿记录](../docs/reviews/2026-12-19-final-drafts/README.md)。

## 归档范围

- **N5 正式教学包。** `n5/` 保存 r3 完整包、r3 到 r7 的原始发布差量，以及已在本地验收的 r7 到 r8 文字差量。882 条音频绑定复用 r3 的 876 份 MP3。每个差量带目标教学 SQLite 和清单。
- **N4 首批录音与验收。** 两个原始录音归档保留编号 0001 至 1402。基础试听归档保存此前采用的 247 份修订 MP3、配音计划和复核记录。第十批差量加上 33 份新录音、更新后的试听清单和 1,249 条网页导出意见。最终验收差量单独保存会话确认、合并意见及验收报告。合并归档后可按相对路径和 SHA-256 恢复选定的 1,402 段。 [N4 本地制作和试听](../docs/content-staging/n4/draft/README.md#本地制作和试听)
- **N3 正式文字包。** `n3/` 保存 r1 的内容清单、署名与许可，可用版本化源码和固定构建镜像按 SHA-256 重建。 [N3 文字包重建](n3/README.md)
- **N2、N1 文字包。** `advanced/` 保存两级课程的联合清单、署名、重建说明、r14 文字包和历版基线归档。 [N2、N1 文字包](advanced/README.md)

新增归档时将相应的清单、配音输入、审核意见和录音一并保存，并更新 `SHA256SUMS`。

## 从归档恢复

在仓库根目录校验归档并解包到新建的暂存目录。以下命令使用[本地开发环境](../docs/development.md#安装与校验)的 `tools` 服务校验 N5 内容。

```powershell
Get-Content content-archive/SHA256SUMS | ForEach-Object {
  $expected, $file = $_ -split '  ', 2
  $actual = (Get-FileHash -Algorithm SHA256 "content-archive/$file").Hash
  if ($actual -ne $expected) { throw "归档指纹不匹配 $file" }
}

$archiveRestore = ".local/audio-restore-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path "$archiveRestore/n5-r3", "$archiveRestore/n5-r7-delta" | Out-Null
tar -xzf content-archive/n5/curve-n5-content-2026-12-03-r3.tar.gz -C "$archiveRestore/n5-r3"
tar -xzf content-archive/n5/curve-n5-r3-to-r7.tar.gz -C "$archiveRestore/n5-r7-delta"
docker compose run --rm -T tools node tools/n5-content-delta.ts stage `
  "$archiveRestore/n5-r3" "$archiveRestore/n5-r7-delta" "$archiveRestore/n5-r7"
```

N5 差量工具会在新目录校验 r7 的教学 SQLite、录音指纹和正文绑定。取已校验的 r7 继续重建 r8。

```powershell
New-Item -ItemType Directory -Path "$archiveRestore/n5-r8-delta" | Out-Null
tar -xzf content-archive/n5/curve-n5-r7-to-r8-drink-cue.tar.gz -C "$archiveRestore/n5-r8-delta"
docker compose run --rm -T tools node tools/n5-content-delta.ts stage `
  "$archiveRestore/n5-r7" "$archiveRestore/n5-r8-delta" "$archiveRestore/n5-r8"
```

r8 教学库 SHA-256 为 `21d01f5d6060ee0fe7c3fbba0fcbda1fa385a20ea0252c6d8b030987eb0f923a`。发布 r8 时使用支持 `productionPrompts` 的程序镜像。回退时将上一个程序镜像和 r7 教学包配套恢复。 [正式目录](../docs/content.md#n5-正式教学目录)

恢复 N4 时按顺序将以下归档解到同一个暂存目录。试听页和选定录音清单位于 `n4-audio/`，原始网页导出位于暂存目录根下的 `n4-audio-feedback.json`。最终验收目录 `n4-audio-human-final-record/` 中的 `conversation-confirmation.json` 记录最后 33 段的确认依据，`feedback-combined.json` 和 `acceptance-final.json` 分别为合并意见和全批验收报告。

```powershell
tar -xzf content-archive/n4/first-batch-audio-0001-0700.tar.gz -C $archiveRestore
tar -xzf content-archive/n4/first-batch-audio-0701-1402.tar.gz -C $archiveRestore
tar -xzf content-archive/n4/first-batch-review.tar.gz -C $archiveRestore
tar -xzf content-archive/n4/first-batch-review-tenth.tar.gz -C $archiveRestore
tar -xzf content-archive/n4/first-batch-acceptance-2026-12-04.tar.gz -C $archiveRestore
```

### 重建 N4 素材暂存包

`first-batch-media-sqlite-2026-12-04.tar.gz` 保存审定素材暂存库及清单。MP3 由上面的原音与修订归档重建。复用的 N5 录音取恢复后的 r7 字节，五十音录音取仓库的审定素材。

```powershell
$reuseRoot = "$archiveRestore/n4-reuse-sources"
$n4Review = "$archiveRestore/n4-audio/review.json"
New-Item -ItemType Directory -Path "$reuseRoot/content" -Force | Out-Null
Copy-Item -LiteralPath content/kana.json -Destination "$reuseRoot/content/kana.json"
(Get-Content -Raw -LiteralPath $n4Review | ConvertFrom-Json).rows | ForEach-Object {
  $asset = $_.reusedFrom
  if ($asset) {
    $source = if ($asset.kind -eq 'kana') { $asset.path } else { "$archiveRestore/n5-r7/audio/$($asset.sha256).mp3" }
    $target = Join-Path $reuseRoot $asset.path
    New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
    Copy-Item -LiteralPath $source -Destination $target
  }
}
docker compose run --rm -T tools node tools/import-reviewed-n4-media.ts `
  "--review=$n4Review" `
  "--feedback=$archiveRestore/n4-audio-human-final-record/feedback-combined.json" `
  "--reuse-root=$reuseRoot" "--output=$archiveRestore/n4-media-rebuilt"
tar -xzf content-archive/n4/first-batch-media-sqlite-2026-12-04.tar.gz -C $archiveRestore
$snapshot = Get-Content -Raw -LiteralPath "$archiveRestore/n4-reviewed-media-2026-12-04/manifest.json"
$rebuilt = Get-Content -Raw -LiteralPath "$archiveRestore/n4-media-rebuilt/manifest.json"
if ($snapshot -ne $rebuilt) { throw '重建的 N4 素材清单与归档不一致' }
```
