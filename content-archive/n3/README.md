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
