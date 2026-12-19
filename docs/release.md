# Curve 常规发布

首发使用 `docker save`、SCP 和 `docker load`，已在线上验证。本文用于 Curve 生产环境的应用与内容更新。线上环境及 SQLite 备份恢复见[服务器运维](operations.md#curve)。

## 准备候选版本

1. 用验收通过的 Git 提交构建 `linux/amd64` 生产镜像，用提交号标识版本。在开发机或 CI 构建，避免在共享生产机执行 `npm ci` 或 Next.js 编译。常规发布使用完整的 Next.js 构建产物和其对应的运行文件。
2. 通过[本地检查](development.md#安装与校验)并在独立 Compose 项目、数据卷和回环端口上启动候选镜像。用已有学习进度的测试库验证登录、续学、作答和复习，按改动范围验证音频及静态资源。候选镜像的健康检查会初始化 SQLite，演练应使用隔离库。
3. 记录 Git 提交、镜像标签和可用的 OCI 摘要、内容批次及配置或数据库结构变更。若有 SQLite 结构变更，先在副本上演练升级与回退，确认新版本写入后上一版能否继续读写。只发布教学内容时按[内容发布](content.md#内容批次与发布)准备。
4. 固定 MP3 在开发环境离线合成，音频按[独立内容发布](#独立内容发布)管理。替换录音时验证旧课次、五十音图公开地址和课内兼容地址，逐字节核对试听定稿。生产默认 `CURVE_CONTENT_SCOPE=published`。经发起人确认使用 `trial` 时，在候选环境核对课程入口及课内录音的登录和进度门槛。用已解锁账号验证完整 GET、HEAD 和 Range，再用匿名及未解锁账号验证受限响应。把通过状态、本次开放范围和待复核项写进清单。 [访问规则](api/client-guide.md#访问频率与每日学习上限) · [人工复核清单](content-review.md)

功能发布时比对现网和候选的课程、音频地址。若要保留现网已开放的内容，用保留该批素材、隔离新增待审素材的候选版本演练。`published` 对应首发范围，`trial` 按本次确认的试用内容开放。

邀请试用候选执行[正式课程完整性预检](#正式课程完整性预检)，再用隔离学员库的新账号逐级确认 N5 至 N1 可选为起点、「今日」能安排新学、课程能开始首课。N5、N4 抽查课程录音，再用已有课次验证续学。记录候选实际加载的内容版本和测试结果。

在 Windows 开发机的仓库根目录构建。从已验收的提交导出临时上下文，构建只读取该提交中的文件。以下命令使用本项目忽略的 `.release` 目录。

```powershell
$revision = git rev-parse HEAD
$short = $revision.Substring(0, 12)
$image = "curve-web:$short"
$context = ".release/source-$short"
New-Item -ItemType Directory -Force -Path .release | Out-Null
New-Item -ItemType Directory -Path $context -ErrorAction Stop | Out-Null
git archive --format=tar --output="$context.tar" $revision
if ($LASTEXITCODE -ne 0) { throw "git archive failed" }
tar.exe -xf "$context.tar" -C $context
if ($LASTEXITCODE -ne 0) { throw "tar extraction failed" }
docker build --platform linux/amd64 --label "org.opencontainers.image.revision=$revision" --tag $image $context
```

### 正式课程完整性预检

生产 `trial` 范围要求同时加载 N5、N4、N3 及 N2/N1 共用的审定包，并设置 `CURVE_REGULAR_MATERIAL=1` 启用 N5 日课。`published` 继续使用首发范围。正式切换命令先在一次性容器内执行 `node src/content/check-course-content.ts`，使用候选镜像、本次发布参数和实际只读挂载检查每个级别。预检只读取教学内容，失败时保留正在运行的服务。候选已经启动时，缺包或校验失败会使 `/api/health` 返回 `503`，容器日志给出对应级别和原因。修正配置或内容后重新预检。 [独立内容发布](#独立内容发布) · [正式切换命令](#切换验收与回滚)

## 传输镜像

| 方式 | 适用情况 | 操作 |
| --- | --- | --- |
| 复用 OCI 镜像层【建议，待演练】 | 有已授权的私有镜像仓库 | 在构建端推送已验收镜像，以提交号标识，记录 `linux/amd64` 的可拉取摘要。生产端用只读凭据按摘要显式拉取，例如 `docker pull --platform linux/amd64 <仓库>/<镜像>@sha256:<摘要>`，将同一引用写入发布参数。 |
| 完整归档【首发已验证】 | 镜像仓库暂未配置或不可用 | 用 `docker image save --output <文件>.tar <镜像标签>` 导出，可压缩为 `.tar.gz`。计算实际传输文件的 SHA-256，按[文件传输](operations.md#curve-文件传输)上传并校验。在生产端执行 `docker image load --input <文件>`，核对导入的标签、架构及已记录的镜像标识。 |
| 镜像归档差量【已验证】 | 生产主机保留一份已核验的上一版归档 | 使用 [差量工具](../tools/curve-oci-delta.py)从两版 Docker 归档生成差量，上传后按旧归档和候选归档的 SHA-256 重建，再导入。 |

现有 [Dockerfile](../Dockerfile) 分开复制生产依赖、`.next`、基础教学文本和源码。Docker 拉取时会复用本机已有且摘要匹配的层。基础镜像和依赖层一致时，代码发布通常只需下载变化的构建产物和运行文件。首次迁入镜像仓库可能仍需全量上传或拉取。常规录音更新使用独立挂载。[内置录音迁出与差量更新](#内置录音迁出与差量更新) · [Docker 镜像拉取](https://docs.docker.com/reference/cli/docker/image/pull/) · [Docker 构建缓存](https://docs.docker.com/build/cache/optimize)

`docker save` 归档包含全部父层。归档差量以生产主机实际保留、能按 SHA-256 校验的旧归档为基线，按 OCI blob 摘要复用其中的字节。完整归档与差量都交付供 `next start` 使用的构建产物和运行文件，保留上一版镜像供回退。[Docker 镜像导出](https://docs.docker.com/reference/cli/docker/image/save/)

```text
python3 tools/curve-oci-delta.py pack <旧镜像.tar> <候选镜像.tar> <差量.zip>
python3 tools/curve-oci-delta.py restore <旧镜像.tar或.tar.gz> <已校验差量.zip> <新建候选镜像.tar> --baseline-sha256 <服务器旧归档摘要> --candidate-sha256 <候选原始归档摘要>
```

打包端先演练重建并核对候选归档摘要。传输前计算差量文件本身的 SHA-256，到达服务器后再查一次。重建成功后用原有 `docker load` 流程导入。

### 部署归档轮换

使用归档差量时，在生产主机的 `/opt/curve/release-archives`（发布账号持有、权限 `0700`）平时最多保留当前版和上一版的完整镜像归档。发布期间可临时保留一份候选归档。验收通过后将候选版留下作为新基线，原当前版作为上一版。验收失败时保留两份原归档。归档采用 `curve-web-<Git 提交号>.tar` 或 `.tar.gz` 命名。目录只存放可由仓库重建的部署归档，所有文件平铺存放。

凡是修改该目录、更新当前镜像或轮换回退版本的操作，都与 [清理脚本](../tools/curve-archive-cleanup.py) 共用 `/opt/curve/.release.lock`。发布和归档写入使用独占锁，结束发布并释放锁后单独执行清理。首次使用可在服务器运行 `install -d -m 0700 /opt/curve/release-archives` 并创建或复用该锁文件。脚本拒绝目录或锁上的符号链接。

生产部署归档的删除只允许通过已提交并通过隔离测试的清理脚本执行。以 JSON 清单填写验收记录中的当前版、上一版归档名称和已知 SHA-256，并在 `delete` 中逐个填写待删文件名。仅在首次建立基线、确实没有上一版待保留时，才填 `"previous": null`。候选归档验收通过前不得列入清理。脚本固定使用上述目录，不递归扫描或按日期自动删包。

```bash
python3 curve-archive-cleanup.py /path/to/reviewed-cleanup.json
python3 curve-archive-cleanup.py /path/to/reviewed-cleanup.json --apply <已审核预览的 approval_sha256>
```

第一条只读核对运行镜像、归档摘要及候选文件身份，输出完整路径、可回收空间、保留版本和审批摘要。执行前须取得该清单的删除授权。第二条持有独占锁并重算预览，任何变化都会拒绝旧审批摘要。执行中断后用剩余文件重新预览，已有删除以脚本逐项输出为准。清理后复查 `df -h /` 和公网 `/api/health`，在运维记录记下实际释放空间。数据库及其备份、在线音频和教学内容、回退配置及 Docker 镜像均在清理范围之外。

## 独立内容发布

基础录音和 N5 至 N3 的教学包均以只读目录交付。学习者 SQLite 位于单独的可写数据卷。新增课程例句时，随所属级别的教学包发布。带录音的素材同时发布录音和绑定。增补材料适用现用程序的内容格式时，沿用原镜像。教学用的基础文本仍随程序镜像交付。

### 内置录音迁出与差量更新

[生产 Compose](../compose.production.yaml) 的 `CURVE_LEGACY_AUDIO_SOURCE` 指向已校验的宿主机版本目录，只读挂载到容器的 `/app/content/audio`。目录布局与仓库 [content/audio](../content/audio) 相同，包括 `kana/`、`n5/` 等音频目录、`n5/vocabulary.json`、`n5-legacy-reviewed-audio.json`、`n5-fixed-listening.json` 及随目录保存的说明文件。五十音图和早期课次沿用现有播放路径，N5 和 N4 的教学包继续使用各自的挂载目录。

1. 首次迁移从已验收的 Git 提交完整导出 `content/audio`。可以从服务器已核验的现用镜像提取内置目录，逐一核对其 MP3 与目标提交的 SHA-256，再补齐目标提交中的两个音频清单和其它变更，复用服务器已有文件。记录基线提交、完整文件 SHA-256 清单和目标目录。目录及文件须可由容器默认的 `node` 用户遍历和读取。
2. 后续在暂存目录复制现用版本，只传新增或 SHA-256 变更的 MP3 及配套索引。根据目标清单处理删除，在暂存目录逐文件核对完整清单。保留历史课次用到的文件路径，并检查录音引用和旧题的试听。若现用材料记录了录音指纹，录音、引用和指纹在同一内容版本内更新。 [文件传输](operations.md#curve-文件传输)
3. 用候选或现用镜像和隔离学习库检查 `npm run content:check`、五十音图试听、已打开的课次、例句和辨音。抽查已解锁账号的完整 GET、HEAD 和单段 Range，以及匿名、未解锁账号的受限访问。确认容器能读到暂存版本之后，切换 `CURVE_LEGACY_AUDIO_SOURCE` 并用现有发布命令重建 `web` 容器。单独更新录音沿用原镜像。公开假名地址的浏览器缓存最长为一小时，验收使用新会话或重新请求并核对响应摘要。
4. 记录上传的文件数、字节数、版本目录和校验结果。回退时把 `CURVE_LEGACY_AUDIO_SOURCE` 指回上一版目录，再重建 `web`。首次迁移回退配套恢复旧镜像和上一份 Compose 配置，沿用学习数据卷。

### N5 教学包

续编起步课按已审教学 SQLite 查找配套 MP3。部署时用 [Compose 挂载配置](../deploy/compose.content.yaml)将 `CURVE_N5_CONTENT_SOURCE` 指向一个已校验的宿主机版本目录，再通过 `CURVE_N5_CONTENT_DIR=/app-n5-content` 让容器读取只读内容。将两个 Compose 文件传给生产命令，或将挂载配置合并到生产 Compose 文件，使备份与发布命令使用同一配置。[生产布局](operations.md#curve) · [N5 内容包](content.md#n5-已审录音与文字内容包)

首次迁移传输完整的已审内容包，为后续差量发布建立基线。内容目录的每个版本由清单、教学 SQLite 和对应 MP3 组成。候选程序用试用模式读取该目录，校验完整内容包、逐课的正文及假名绑定，再切换。已有历史地址继续按课次和账号权限使用。

1. 从已校验的服务器基线按 SHA-256 计算差量，仅上传宿主机缺少的新 MP3。替换录音生成新指纹，再更新教学 SQLite 里的素材绑定。未变文件在服务器侧复用，历史文件按使用中的课次和回退需求保留。随差量交付目标内容清单和教学 SQLite，或交付能在暂存库中重建同一目标状态的版本化变更。
2. 在暂存目录复用旧文件并补齐新文件，再装载目标教学 SQLite。完整核对 SQLite、MP3 指纹、对应正文、所需文件和程序兼容性。使用当前程序镜像或已验收的新程序镜像检查历史课次续学、录音播放及缓存。缺项时保留现用版本。
3. 保存现用程序镜像和内容版本这一对发布参数，一次切换到已通过校验的新内容版本。单独修订内容沿用原镜像，切换时只重建或重启 `web`。兼有程序变更时再传新镜像或镜像差量。用户学习 SQLite 的结构升级在单独的备份、迁移及回退流程中处理。
4. 核对实际读到的内容版本、外部播放及既有课程续学。回退选择原来兼容的程序镜像和内容版本，并保留学习数据卷。记录基线与目标版本、上传的 MP3 数量和字节数、清单与数据库摘要以及验收结果。

在准备机用 Node.js 24 和已安装项目依赖导出差量。在暂存端用同一已验收工具对基线重建到新目录。

```text
node tools/n5-content-delta.ts create <已校验基线包> <完整目标包> <新差量目录>
node tools/n5-content-delta.ts stage <已校验基线包> <解包后的差量目录> <新内容版本目录>
```

传输目录中的 `delta.json`、目标 `manifest.json`、教学 SQLite 和新增指纹的 MP3。按[文件传输](operations.md#curve-文件传输)核对归档。重建后仍需跑完整目录校验和应用验收。在首次差量切换前，叠加 [历史内容挂载配置](../deploy/compose.content-history.yaml)，令 `CURVE_N5_HISTORY_SOURCE` 指向保留已验收版本的目录。历史目录只放需保留的 N5 包。每次换包都要把原现用包纳入下一版历史目录。切换前用候选镜像的应用账号和实际只读挂载，通过 `retainedContentAudioFile` 读取新增及移出当前包的指纹，逐一比对 SHA-256。检查历史根目录可列举、子目录可访问，切换后复查。旧复习题按保存的指纹查阅留存录音，历史查询只服务本人的有效复习题。先验收旧题，再从另一账号或公开音频地址核对访问条件。

### N4 课程包

按[本地构建流程](development.md#n4-分模块本地验收)从已提交的课表、判分表和审定录音包生成 `course.json`。发布目录包含该文件、素材清单、审定素材 SQLite 和按 SHA-256 命名的 `audio/`。传输时随包提供完整文件摘要清单。可以先确认现有 N5 或 N4 挂载有同一指纹的实际 MP3，在服务器的 N4 暂存目录复用对应文件。全部文件校验后再启用新目录。

将 [N4 只读挂载](../deploy/compose.n4-content.yaml)合入线上 Compose，选择 `CURVE_N4_CONTENT_SOURCE` 对应的已校验版本。安装前确认候选容器的 `node` 用户能遍历目录和读取全部录音。保留进行中会话所需的旧指纹文件。通过[正式课程完整性预检](#正式课程完整性预检)后，再验证 N4 课程目录、课内点播、作答与续学，以及 N5 原有账户路径。

### N2 和 N1 文字课程包

从[高级课程归档](../content-archive/advanced/README.md)核对压缩包和解包后的 SHA-256，并按清单验证 SQLite。将 SQLite 放入独立的版本目录，命名为 `advanced-reviewed.sqlite`。用[高级课程只读挂载](../deploy/compose.advanced-content.yaml)设置 `CURVE_ADVANCED_CONTENT_SOURCE` 与 `CURVE_ADVANCED_CONTENT_SHA256`。把叠加后的挂载及环境配置合并到线上 Compose，备份服务沿用同一个配置文件。

生产仅在 `trial` 范围启用两级。健康检查核对 SQLite 文件摘要、两级已审记录与课程结构。保留现用 N5、N4、N3、历史录音及影视清单挂载。先在隔离环境验证开课、判分、续学和旧版学员库兼容，再切换。

### N3 文字课程包

N3 r2 和共用正式课程服务一起发布。候选镜像必须能读取 r2 新增的题目干扰项字段。预演时分别核对 N3 r2 和旧 N3 r1。回退将程序镜像与只读 N3 内容挂载同时恢复为上一组，并沿用学员卷。共用会话和复习日志在重新升级后可用，旧版期间继续保存其兼容课次和作答。 [r2 内容恢复](../content-archive/n3/README.md) · [共用课程验收](development.md#正式课程联合验收)

从已复核的文稿构建正式包，使用 [N3 归档](../content-archive/n3/README.md) 中的固定工具版本和清单校验生成结果。发布目录包含 `manifest.json`、`n3-reviewed-course.sqlite` 和 `NOTICE.md`，当前版本为文字课程。保留版本化目录，按实际传输字节核对摘要。候选机的 `node` 用户需能遍历目录并读取三个文件。

叠加 [N3 只读挂载](../deploy/compose.n3-content.yaml)，用 `CURVE_N3_CONTENT_SOURCE` 选择已校验的宿主机目录。应用在 `trial` 范围下验证课程、批次、批准状态及 SQLite 和署名文件的摘要。预检发现配置内的正式包不完整时，`/api/health` 返回 `503`。`published` 范围保留首发内容。邀请试用通过 N3 叠加文件启用该课程。

若用 `--read-only` 启动一次性预检容器，另用 `--tmpfs /tmp:rw,nosuid,nodev,mode=1777,size=64m` 提供 SQLite 查询所需的临时文件空间。内容版本目录继续只读。

仅更换 N3 教学包时，复用现用程序镜像及学员数据卷。在隔离库用旧包开课，切到候选后续做，切回旧包继续作答，再启用候选并核对回退期间的记录。通过后只更新 `CURVE_N3_CONTENT_SOURCE`，重建 Curve 的 `web`。回退恢复上一个已校验的 N3 挂载及发布参数，沿用现场学员库。真实答题由服务端保存的题面、选项和判分版本决定。 [跨版本验收](development.md#n3-题库修订验收与复核导出)

从仍内置基础录音的现网基线切换时，先建立独立录音版本目录，并校验两个随目录挂载的音频索引。保持现用 N5、N4、历史录音和影视清单版本。先在隔离 Compose 项目中用 v13 学员库的备份副本练习升级至 v14，核对 N5、N4 的原课次及录音、N3 入口和判分，再切回上一个程序和对应挂载配置。回退继续用同一学员库。再次启用候选后核对 N3 断点和回退期间的新作答。 [基础录音迁出](#内置录音迁出与差量更新) · [常规回退](#切换验收与回滚)

### 影视清单独立发布

首次接入时，以候选镜像的校验器把初始 `media-recommendations.json` 写入发布目录，再将 [Compose 影视挂载配置](../deploy/compose.media.yaml)合入生产 Compose。宿主机的 `CURVE_MEDIA_CONTENT_SOURCE` 指向已存在的发布目录，`web` 以只读方式挂载整个目录。目录及文件须可由容器用户读取。此后 `/media` 每次访问读同一路径。独立更新影视清单沿用现有镜像和运行中的容器。

当线上版本到候选版本之间只增补或编辑影视条目，且现网程序能读取新清单时，在开发机运行有关的影视测试。扩展清单格式时，先切换程序，再发布新清单。回退到旧程序前，将清单恢复到旧程序能读取的版本。

```powershell
docker compose run --rm -T tools node --test tests/media-recommendations.test.ts tests/media-catalog-publication.test.ts
```

按[文件传输](operations.md#curve-文件传输)把已验收的 JSON 和 [发布脚本](../tools/publish-media-catalog.ts)放入本次专用收件目录并核对 SHA-256。在生产主机复用运行中的镜像来校验与发布。示例中的目录应填写本次确认的实际路径。首次接入时，将函数内的镜像查找改为已导入且确认过的候选镜像。

```bash
media_dir=/opt/curve/media-content
media_stage=/opt/curve/incoming/media-RELEASE_ID
publish_media() (
  set -e
  flock -n 9
  image=$(docker inspect --format '{{.Image}}' curve-production-web-1)
  docker run --rm --pull never --network none --read-only \
    --user "$(id -u):$(id -g)" \
    --mount "type=bind,src=$media_dir,dst=/app-media-content" \
    --mount "type=bind,src=$media_stage,dst=/app-media-stage,readonly" \
    --mount "type=bind,src=$media_stage/publish-media-catalog.ts,dst=/app/tools/publish-media-catalog.ts,readonly" \
    --entrypoint node "$image" /app/tools/publish-media-catalog.ts "$1" /app-media-content "$2"
) 9>>/opt/curve/.release.lock
publish_media publish /app-media-stage/media-recommendations.json
```

脚本按应用当前的格式校验 JSON，先保存按 SHA-256 命名的版本，再以同目录的原子替换更新正式文件。记录输出中的 `sha256`、`previousSha256` 和 `works`。线上确认 `/media` 的作品数、改动条目的分类、观看状态及链接，并检查 `/api/health`。这项验收只涉及公开页面和健康接口。

需要恢复时，用本次记录的 `previousSha256` 执行 `publish_media rollback <上一版 SHA-256>`，再检查同一组页面。发布脚本在异常中断时可能留下 `.publish-lock` 空目录，确认已无正在执行的影视发布后可用 `rmdir` 移除，再重试。

## 切换、验收与回滚

1. 提前拉取或导入候选镜像，核对目标平台和摘要。确认磁盘能同时保存候选镜像、上一版及备份，避开每日备份任务的运行时段。执行一次[线上 SQLite 快照](operations.md#导出-sqlite)，保存当前镜像引用及 `release.env` 到 Curve 的私有发布记录。记录 Curve 的容器、回源端口和公网健康基线。 [生产检查范围](operations.md#curve)
2. 安排适合 Curve 短暂中断的窗口，准备 `release.env` 中的 `CURVE_IMAGE`、本次确认的内容范围和对应的只读内容版本。如果 Compose 文件随候选版变化，先核对配置差异并保存上一版。使用[生产 Compose 命令](operations.md#操作-curve-的-compose)校验候选配置并执行[正式课程完整性预检](#正式课程完整性预检)。通过后只重建 `curve-production` 的 `web`，沿用现有 `127.0.0.1:18082`、数据卷及共享 Caddy 路由。

   ```bash
   "${compose[@]}" config --quiet &&
   "${compose[@]}" run --rm --no-deps --pull never -e CURVE_DB_PATH=:memory: web node src/content/check-course-content.ts &&
   "${compose[@]}" up -d --no-deps --no-build --pull never --wait --wait-timeout 90 web &&
   curl -fsS http://127.0.0.1:18082/api/health
   ```

3. 核对 Curve 的运行镜像、数据库路径、容器状态和回源端口。公网核对 HTTPS、页面和已有验收账号的学习进度，验证本次变更的入口与音频。发布五十音图时，从 `/kana` 点击试听并检查 `/audio/` 的文件响应。记录镜像、数据库路径、备份和验收结果。 [Docker Compose 更新行为](https://docs.docker.com/reference/cli/docker/compose/up/)
4. 发生回归且数据库与旧版兼容时，恢复上一组程序镜像、内容版本和对应 Compose 参数，重跑切换与验收。回退镜像早于预检命令时，按该版发布记录确认程序和挂载版本，再执行 Compose 配置校验、重建和健康检查。普通代码或内容回滚保留学习 SQLite 现有写入。若旧版无法读取新写入的结构、题目或音频引用，先保全当前学习库，按已经演练的兼容方案或[SQLite 恢复流程](operations.md#导入与恢复-sqlite)处理。旧快照切回会舍弃快照之后的状态，需要先确认影响。

启用常规期练习后，回退演练需包含已有 `production_hinted`、`production_revised`、`reading_followup`、`fixed_listening_played` 的数据库。选择仍使用旧事件表的现网基线，或能跳过未知事件类型的新版镜像作为候选回退目标，并实际验证学习及导出。早期只接受固定事件类型的 v2 开发镜像仍需单独做兼容检查。

### 分组学习发布的兼容回退

分组学习开始保存回顾步骤后，首次发布使用基于原现网版本 `33361db906d6` 的兼容镜像回退。兼容镜像沿用原排题，能继续新版生成的会话，并把已经回顾过的作答按弱证据记录。起步课已揭晓的参考答案和复习回顾位置也可续做。回退继续使用现场学员卷。

在仓库根目录运行 [兼容镜像构建脚本](../tools/build-grouped-study-rollback.ps1)。脚本给镜像添加基线提交标签和[兼容补丁](../tools/curve-grouped-study-rollback.patch)的 SHA-256 标签。用[演练脚本](../tools/rehearse-grouped-study-rollback.mjs)在隔离学员库上依次验证旧会话、候选会话、兼容回退写入和候选读回，再部署候选。在发布记录保留兼容镜像引用、OCI 清单摘要和具体回退参数。

### 学习库兼容层退役

先发布共用日志和正式课会话的直接写入版本。学员库仍为 v15，旧表和镜像写入继续支持原生产镜像同卷回退。这一版本须能读取 v16 并仅使用共用表，以便成为下一批的同卷回退目标。

确认过渡镜像完成生产验收后，用生产备份副本演练过渡版开课、候选版升级和续学、回退过渡版继续写入、候选版再次升级。检查假名和起步课、正式课断点、重复提交和错答原文。v16 在编号迁移中最后补录可确认的旧记录，关闭 008 和 015 的同步触发器并将旧表归档在学员库内。

v16 已完成上述演练。`curve-web:ec8041085bb3` 是最低的已验收同卷回退镜像，回退应继续使用当前 v16 学员库及相应发布参数。`curve-web:d980b79ed0e9` 及更早镜像需要匹配的旧版快照，仅用于独立恢复验证。 [上线与回退记录](operations.md#2026-12-05-学习库-v16-兼容层退役上线)

### N3 r1 首发验收数据清理

清理唯一经核对的首发验收账号前，生成私有的 SQLite 快照并用副本演练。停 Curve 后，在原学员卷用 [定点清理工具](../tools/cleanup-n3-r1-smoke.ts) 重新核对账号、旧作答和课次再写入。程序切换与回退沿用已清理的 v16 卷。上线以新的一次性验收账号跑通当前课次。恢复清理前备份时，先在隔离副本确认该验收账号已清理，再按常规流程决定是否恢复。 [SQLite 导入与恢复](operations.md#导入与恢复-sqlite)

### 网页切换到 v1

切换验收时确认新版网页的登录、作答和续学请求走 `/api/v1`，并抽查学习接口返回的音频地址。旧 JSON 路由为仍打开的旧版网页提供过渡。网页上线并确认旧 JSON 请求已停止后，可移除这些兼容路由。录音仍按学员接口返回的地址获取，运维继续使用 `/api/health`。

准备回退时验证目标镜像也能响应 v1。可以用引入两套 JSON 路由的提交 `51d38d2` 构建回退候选，使已打开的新版网页在回退后仍可登录和续学。

### 回退到只识别音频路径的旧镜像

新假名课次按假名或辨音选项的标识找录音。若目标旧镜像只识别音频文件路径，先停止 Curve 的 `web` 并备份当前数据。保持候选镜像参数，在同一 Curve 数据卷执行以下命令，数据库路径按当前配置替换。

```bash
"${compose[@]}" run --rm --no-deps web npm run db:prepare-audio-rollback -- /app-data/curve.sqlite
```

转换在一个事务里为快照补齐旧镜像所需的路径，保留原音频引用、学习断点和作答事件。记录输出的课次与题目数。成功后再切换镜像，并复查续学与试听。任何无法解析的引用会使整次转换回滚。

每次保留实际传输方式、体积、耗时、验收项和回退结果。[2026-12-02 差量发布实测](operations.md#2026-12-02-学习流程及内容审核发布)记录了限速 SCP、复用旧镜像层和归档校验的结果。发布流程已整理为 `$curve-release` skill。
