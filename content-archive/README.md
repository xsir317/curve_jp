# 教学音频归档

这里保留可以按字节恢复的教学录音和对应版本。发布时仍按[独立内容发布](../docs/release.md#独立内容发布)选择并挂载通过验收的内容包。学员资料和作答记录见[学员 SQLite 备份](../docs/operations.md#sqlite-备份与恢复)。

## 归档范围

- **N5 正式教学包。** `n5/` 保存 r3 完整包和 r3 到 r7 的原始发布差量。r7 的 882 条音频绑定复用 r3 的 876 份 MP3，差量带正式教学 SQLite 和清单。两个归档一起保存，便可恢复现行 r7 和历史 r3 的录音与教学数据。
- **N4 首批在审录音。** `n4/` 的前两个归档保留编号 0001 至 1402 的原始 MP3。试听归档包含 42 次已采用修订的 247 份 MP3，以及当前试听页、配音计划、修订记录、历史试听清单和汇总反馈。当前试听清单仍是 1,402 段，按清单中的相对路径和 SHA-256 找到当前选定版本。 [N4 本地制作和试听](../docs/content-staging/n4/draft/README.md#本地制作和试听)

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

N5 差量工具会在新目录校验 r7 的教学 SQLite、录音指纹和正文绑定。恢复 N4 时将以下三个归档解到同一个暂存目录，然后打开 `n4-audio/index.html` 继续试听。汇总意见在暂存目录根下的 `n4-audio-feedback.json`。

```powershell
tar -xzf content-archive/n4/first-batch-audio-0001-0700.tar.gz -C $archiveRestore
tar -xzf content-archive/n4/first-batch-audio-0701-1402.tar.gz -C $archiveRestore
tar -xzf content-archive/n4/first-batch-review.tar.gz -C $archiveRestore
```
