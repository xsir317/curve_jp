# 教学音频归档

这里保留可以按字节恢复的教学录音和对应版本。发布时仍按[独立内容发布](../docs/release.md#独立内容发布)选择并挂载通过验收的内容包。学员资料和作答记录见[学员 SQLite 备份](../docs/operations.md#sqlite-备份与恢复)。

## 归档范围

- **N5 正式教学包。** `n5/` 保存 r3 完整包和 r3 到 r7 的原始发布差量。r7 的 882 条音频绑定复用 r3 的 876 份 MP3，差量带正式教学 SQLite 和清单。两个归档一起保存，便可恢复现行 r7 和历史 r3 的录音与教学数据。
- **N4 首批录音与验收。** 两个原始录音归档保留编号 0001 至 1402。基础试听归档保存此前采用的 247 份修订 MP3、配音计划和复核记录。第十批差量加上 33 份新录音、更新后的试听清单和 1,249 条网页导出意见。最终验收差量单独保存会话确认、合并意见及验收报告。合并归档后可按相对路径和 SHA-256 恢复选定的 1,402 段。 [N4 本地制作和试听](../docs/content-staging/n4/draft/README.md#本地制作和试听)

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

N5 差量工具会在新目录校验 r7 的教学 SQLite、录音指纹和正文绑定。恢复 N4 时按顺序将以下归档解到同一个暂存目录。试听页和选定录音清单位于 `n4-audio/`，原始网页导出位于暂存目录根下的 `n4-audio-feedback.json`。最终验收目录 `n4-audio-human-final-record/` 中的 `conversation-confirmation.json` 记录最后 33 段的确认依据，`feedback-combined.json` 和 `acceptance-final.json` 分别为合并意见和全批验收报告。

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
