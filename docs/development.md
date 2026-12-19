# 本地开发

## 当前状态

学习应用在本地 Docker Compose 运行。`web` 服务承载 Next.js 网页、API 和 SQLite，`tools` 服务使用 Node.js 24 运行内容校验及测试。完整试用环境默认要求正式课程 N5 至 N1。仅验收假名阶段和前三节起步课时，可显式选择轻量模式。 [首次加载与就绪检查](#首次加载与就绪检查)

## 安装与校验

启动 Docker Desktop，在仓库根目录运行：

```powershell
docker compose run --rm tools npm ci --ignore-scripts --no-audit --no-fund
docker compose run --rm tools npm test
docker compose run --rm tools npm run typecheck
docker compose run --rm tools npm run content:check
docker compose run --rm -e NEXT_TELEMETRY_DISABLED=1 tools npm run build
```

首次安装会从 npm 公共注册表下载锁定的依赖。`tools` 每次执行完即退出，源码从宿主机挂载，依赖保存在 Compose 的 `node_modules` 卷。修改依赖后重跑 `npm ci`。

`typecheck` 先按当前源码生成 Next.js 路由类型，再校验源码、测试和生成的路由契约。独立类型检查使用 `.next/types`，开发服务器的路由缓存保存在 `.next/dev/types`。

`content:check` 校验文件结构、唯一标识和跨文件引用，并输出实际条数与待审核条数。退出码 `0` 表示结构和引用通过。内容检查可离线运行，无需 API 密钥。

### N5 分词报告

安装锁定的开发依赖后，可在本地对现有 N5 样例生成分词报告。

```powershell
docker compose run --rm -T tools npm run content:segment
docker compose run --rm -T tools npm run --silent content:segment -- --json
```

简报列出词形收录、读法候选、词表未收录和分词未知的计数。JSON 按语料给出分词、原形、从 1 开始的位置、候选词形与知识点 ID，以及未找到候选的人工词汇标注。命令只读，成功生成报告即以 `0` 退出，待复核项随结果输出。样例结果和适用范围见 [N5 分词实测](content.md#n5-分词实测)。

### 导出学习事件

本地 `web` 运行期间，可从开发机导出学习事件。目标文件可放在已被 Git 忽略的 `.local` 目录。

```powershell
New-Item -ItemType Directory -Path .local -Force | Out-Null
New-Item -ItemType Directory -Force .local | Out-Null
docker compose exec -T web sh -c 'npm run --silent learner:export > .local/learner-events.ndjson'
```

命令只读打开 `CURVE_DB_PATH`（缺省为 `data/curve.sqlite`），按事件序号向标准输出逐行写入 JSON。第一行的 `format` 为 `curve.learner-events`，`version` 为 `2`，后续每行是一条事件。导出包含概念已读、掌握声明、完整起步对话播放、常规期阅读、正式课首次见卡和课次完成，并附假名出口的文字种类。正式课事件记录可查到的级别和内容版本，历史 N5 作答保留原有证据。导出保留系统生成的学习者 ID、内容标识、作答结果、证据、用时及有记录的错答原文与所选项。账号资料、凭据和会话标识省略。文件供项目维护者分析。

命令需要已经迁移出学习事件表的数据库。出错时退出码为非零，忽略该次输出。

### N2 词汇复习负担模拟

```powershell
docker compose run --rm -T tools node tools/simulate-n2-review-load.ts
docker compose run --rm -T tools node tools/simulate-n2-review-load.ts --words 3000 --new-per-day 10 --days 350 --runs 32
```

脚本使用合成词条和应用的常规优先级 FSRS-7 参数，目标保持率 90%，随机扰动关闭。每个词模拟一个独立考查维度，首次独立考查记为答对，此后用固定概率生成错答。两个场景按种子、词条及复习次数配对抽样。每天只做一轮，到期的全部做完，分钟级学习或重学步骤等到下一轮。模拟省略真实题型、复习前回顾、预算截断和各级队列混排。 [脚本](../tools/simulate-n2-review-load.ts)

默认模拟 2,500 词、675 天，每组 32 次。每天新学 4、6、8、10、12 词分别在第 625、417、313、250、209 天学完。脚本可用 `--new-seconds` 和 `--review-seconds` 改估时。以下沿用每个新词 30 秒、每道复习题 20 秒的示例参数。

| 每日新词 | 5% 错率，日均 / P95 分钟 | 10% 错率，日均 / P95 分钟 | 13% 错率，日均 / P95 分钟 |
|---:|---:|---:|---:|
| 4 | 9.9 / 11.7 | 14.6 / 17.3 | 19.5 / 23.0 |
| 6 | 14.3 / 16.3 | 20.0 / 23.0 | 25.5 / 29.3 |
| 8 | 16.2 / 19.3 | 22.6 / 26.3 | 28.5 / 32.7 |
| 10 | 19.4 / 21.7 | 26.6 / 30.3 | 33.1 / 37.3 |
| 12 | 22.9 / 25.3 | 30.7 / 34.7 | 37.7 / 42.7 |

在持续新学期间逐日滚动取 30 天窗口，表内分别取最高日均和最高 P95。P95 由同档同一窗口全部模拟日的每日耗时计算。预算换算从已测档位里选同时满足日均不超过预算、P95 不超过预算 110% 的最高档。

| 每日预算 | 5% 错率，起步词数 | 10% 错率，起步词数 | 13% 错率，起步词数 |
|---:|---:|---:|---:|
| 10 分钟 | — | — | — |
| 15 分钟 | 6 | — | — |
| 20 分钟 | 10 | 4 | — |
| 25 分钟 | 12 | 8 | 4 |
| 30 分钟 | 12 | 10 | 8 |
| 40、45 或 60 分钟 | 12 | 12 | 12 |

破折号表示最低已测档 4 词也超出阈值。12 词是本次最高已测档。时长结果受模拟的单维度和示例估时约束，真实学员配额仍需用个人数据校准。

每天新学 10 个的原 300 天对照可用 `--new-per-day 10 --days 300` 复跑。下表是各窗口内的每日复习题数，第 250 天学完词表，其后只复习。

| 天数 | 10% 错率均值 / p95 | 13% 错率均值 / p95 |
|---|---:|---:|
| 1–30 | 18.2 / 31 | 20.4 / 35 |
| 71–100 | 42.2 / 55 | 51.5 / 65 |
| 171–200 | 61.8 / 72 | 79.4 / 93 |
| 221–250 | 64.8 / 76 | 84.3 / 97 |
| 271–300 | 36.4 / 46 | 53.9 / 65 |

两档实测错率为 10.00% 和 12.98%，300 天平均累计复习 14,318 题和 18,300 题。可用同一模型比较不同日新增量。若进一步比较高峰延期策略，需要让错答概率随实际复习时点和预计记忆保持率变化，并观察积压是否持续增长。

### N5 学习事件重放基准

```powershell
docker compose run --rm -T tools node tools/benchmark-n5-replay.ts
docker compose run --rm -T tools node tools/benchmark-n5-replay.ts --stress
```

脚本只使用临时 SQLite 和合成事件。模拟 686 个词汇义项、86 个语法用法和 90 天，其中 78 天练习。词汇覆盖听辨、产出及适用的读音，语法覆盖接续和产出。两档保留相同的首次作答和 78 条阅读事件，各生成 2,092 张维度卡。典型量按固定规则抽取间隔复习，合计 3,327 次判分作答，平均每个练习日 42.7 次。高强度量保留全部安排的复习，合计 7,751 次判分作答，平均每个练习日 99.4 次。作答走实际事件写入，读取走正式事件日志及 Zod 校验，掌握状态由 FSRS 重放。[基准脚本](../tools/benchmark-n5-replay.ts)

2026-12-02 在 Docker Desktop 的 Linux x64 容器实测。容器可见 i7-12700H 的 20 个逻辑线程和 15.4 GiB 内存，运行 Node.js 24.22.1 和 SQLite 3.53.4。每组预热 8 次，再轮换顺序测 41 次。结果是单学习者、暖缓存下的一次工作负载耗时。

| 工作负载 | 典型中位数 | 典型 p95 | 高强度中位数 | 高强度 p95 |
| --- | ---: | ---: | ---: | ---: |
| SQLite 读取和校验 | 14.06 ms | 22.48 ms | 32.63 ms | 37.17 ms |
| 只重放已校验的事件 | 48.49 ms | 84.68 ms | 100.13 ms | 131.06 ms |
| 读取、校验和重放一次 | 62.44 ms | 85.05 ms | 136.45 ms | 154.88 ms |
| 连续完整读取和重放三次 | 189.14 ms | 367.41 ms | 406.90 ms | 483.21 ms |

两档完整重放三次的中位数均约为一次的三倍。单独复测典型量时，完整重放一次的 p95 为 71.16 ms，三次的 p95 为 209.55 ms。起步复习作答复用事务内首次读取的事件，加入已落库的作答后再重放。新增测试将首次作答和重复提交各限制为一次事件读取。跨请求缓存留待目标主机的并发测量后决定。基准未测冷启动、并发请求、网络和页面渲染。

### N3 规模的正式复习基准

```powershell
docker compose run --rm -T tools node tools/benchmark-formal-review.ts .local/n3-r1 10000
docker compose run --rm -T tools node tools/benchmark-formal-review.ts .local/n3-r1 50000
```

脚本加载已审 N3 r1 的 41 个模块、204 课、2,213 张卡、2,313 道题及 2,282 组考查项和维度。临时学员库使用正式事件写入函数记录合成作答及课程进度。10,000 和 50,000 次作答用于测量单用户历史量增长的影响。两档使用同一课程构成，各工作负载预热 5 次后轮换测量 21 次。2026-12-05 在本地 Linux x64 容器实测，CPU 为 i7-12700H，Node.js 24.22.1，SQLite 3.53.4。[基准脚本](../tools/benchmark-formal-review.ts)

| 工作负载 | 10,000 条中位数 | 10,000 条 p95 | 50,000 条中位数 | 50,000 条 p95 |
| --- | ---: | ---: | ---: | ---: |
| SQLite 读取与证据校验 | 57.90 ms | 63.88 ms | 283.56 ms | 329.59 ms |
| FSRS 重放已校验证据 | 135.66 ms | 143.64 ms | 682.96 ms | 766.59 ms |
| 读取 N3 课程状态 | 204.31 ms | 213.73 ms | 1,024.14 ms | 1,686.23 ms |
| 读取共用复习状态 | 206.35 ms | 219.72 ms | 1,019.72 ms | 1,493.01 ms |

50,000 条历史下的状态读取约需 1 秒，适合纳入 N2、N1 接入前的性能验收。当前继续从学习事件重放。目标主机上先测并发请求和真实历史量，若成为瓶颈，再验证可由事件重建并校验的新旧状态投影。此基准覆盖后端暖缓存，线上网络、冷启动、多人并发和客户端渲染仍待实测。

### 正式课程联合验收

学习规则变更按[项目约定](../AGENTS.md#学习逻辑与验收同步)同步维护测试和演练。先列出受影响的学习入口、旧会话和预期事件，用旧实现复现问题，再在同一分支更新逻辑、断言及演练。对共用调度、证据、判分和跨级流程执行全套。只改一个入口时，运行对应单元测试及下表受影响的项目。另有假名、起步、客户端交互或迁移影响时，同步运行相应的专项验收。

使用[本地审定课包](../content-archive/README.md#2026-12-19-本地全量候选)。根目录下按需放置 `n5/`、`n4/`、`n3/` 和 `advanced.sqlite`。以下示例在仓库根目录执行。

```powershell
$packages = ".local/course-20261219"
docker compose run --rm -T tools npm run typecheck
docker compose run --rm -T tools npm run verify:study -- $packages
```

| 参数 | 需要的课包 | 验收范围 |
| --- | --- | --- |
| `test` | N5、N4 | 全部自动化测试，包含 N3 全课程导入和续学，以及需要挂载课包的用例 |
| `n5` | N5 | 起步门槛、日课、跨天复习、强弱证据、资料与听读解锁 |
| `n4` | N5、N4 | 起点与补学、全课答题、录音、N5 未完成会话和 N4 复习共用时间 |
| `formal` | N5、N4、N3 | 生产模式下的学习门禁、混合复习、旧断点、重复请求、音频 HEAD 和 Range |
| `advanced` | N2、N1 联合库 | 核心与选修、实际投放、补学、混合复习、次日续学。传 `--baseline` 增验高级库升级与回退 |
| `n3-revision` | N3 新旧包 | 传 `--n3-baseline`，用于 N3 词义题干扰项变更。找到实际变化的题，抽一题验证旧会话快照、新版动态或固定选项及判分，并核对历史词条身份 |

不指定项目时执行前五项，提供 N3 对照包时追加第六项。指定项目时仅执行列出的项目。涉及上述版本切换时提供对应基线，未提供时在看板注明没有验证该路径。

```powershell
# 仅验收 N4 和三等级混合复习
docker compose run --rm -T tools npm run verify:study -- $packages n4 formal

# 全套并验证两组版本切换
docker compose run --rm -T tools npm run verify:study -- $packages `
  --baseline=.local/advanced-n2-n1/development-r19-final.sqlite `
  --n3-baseline=.local/n3-r6-37688a1
```

各项并行使用隔离进程和合成学员，演练只写内存学员库。复习按实际展示的提示卡和题目顺序核对每次作答。先看对应卡片再答按弱证据核对，独立复习按强证据核对，提示卡计入预算。新会话重新判断。全量测试自动设置 `CURVE_N5_CURRICULUM_CHECK_DIR` 和 `CURVE_N4_MEDIA_CHECK_DIR`。缺包、测试空跑、跳过、未完成或任一子进程失败均返回非零退出码。单独运行 `npm test` 时，缺少挂载的检查仍会跳过。

提交前对照最终差异复查。回执等受指纹保护的文档应保留原版，后续说明写入交接文档。更改课包输入或审核依据后，重新构建受影响的包并核对清单。变更涉及本轮 857 条定稿时，另执行 `node tools/check-reviewed-packages.mjs <课包根目录>`。记录测试数、执行项目、对照版本、结果和未覆盖项。

### 邀请试用反馈回归

2026-12-06 使用已恢复的 N5、N4 内容运行 515 项应用测试，全部通过。类型检查和 Next.js 应用构建通过。

起点调整验收覆盖旧客户端保存资料、已选 N3 后改回 N5、N4 调回假名后从「今日」续做原 N5 与 N4 课次，以及学习事件的完整性。报错验收覆盖起步课、N5 教学卡、正式课题目及实际排出的跨级复习题。重复提交只写一条，账号或步骤对不上时拒绝记录。v17 增加 `formal_content_issue_reports` 保存正式课反馈，`content_issue_reports` 继续保存起步课反馈。旧正式课快照缺少的课次或版本字段留空。 [客户端约定](api/client-guide.md#内容报错) · [迁移验收](../tests/legacy-study-bridge.test.ts)

起步课回归覆盖全角及半角标点、纯标点答错、假名长音和罗马字读音符号。启用 r15 候选时可用独立内存学员库验收两级全部 150 课、2,152 道题、跨级复习去重、共用额度及次日续做。旧 r14 开课的两级实际会话已验证可以在候选上沿用原题和断点。 [候选下载与校验](../content-archive/advanced/README.md#r15-读音练习开发候选)

```powershell
$advancedCandidatePath = '.local/<r15-candidate 解包目录>/advanced-reviewed-r15-candidate.sqlite'
docker compose run --rm -T tools node tools/rehearse-advanced-study.ts $advancedCandidatePath
```

### N3 题库修订验收与复核导出

用与 `content-archive/n3/manifest-r2.json` 一致的发布包，以及新生成的 r3 候选。演练脚本使用内存学习库，核对课程、词卡和知识点，并验证 r2 课次在 r3 上续做时保留原有选项、判分和作答版本。r3 新开课次走新版候选池。

```powershell
docker compose run --rm -T tools node tools/rehearse-n3-question-revision.ts .local/n3-r2-approved .local/n3-r3-final-review
docker compose run --rm -T tools node tools/export-n3-question-review.ts .local/n3-r3-final-review .local/n3-r3-review-rebuilt.md .local/n3-r2-approved
```

导出文件必须使用新路径，以便保留已回填的复核结论。省略最后的对照包参数时，导出教学包中标记待复核的全量题。 [r3 外部复核表](reviews/2026-12-05-n3-r3-question-review.md)

送 r4 补审时，分别用线上 r2 和已复核的 r3 与候选演练。脚本会额外检查「誠に」旧快照按原题号和内容版本完成作答，复习沿用知识点并取到候选题号。

```powershell
docker compose run --rm -T tools node tools/rehearse-n3-question-revision.ts .local/n3-r2-approved .local/n3-r4-followup
docker compose run --rm -T tools node tools/rehearse-n3-question-revision.ts .local/n3-r3-final-review .local/n3-r4-followup
docker compose run --rm -T tools node tools/export-n3-question-review.ts .local/n3-r4-followup .local/n3-r4-review-rebuilt.md .local/n3-r3-final-review r3..r4
```

### 学习库退役跨镜像验收

用[跨镜像验收脚本](../tools/rehearse-study-bridge.mjs)在四个一次性容器里运行 `seed`、`advance`、`rollback`、`verify`。容器分别使用原镜像、候选、原镜像和候选，挂载同一组审定内容。每个容器以 `/before.sqlite` 只读挂载上一轮快照，用 `/scratch/curve.sqlite` 进行写入。调用时在步骤后传预期数据库版本。脚本将独立 SQLite 快照写入标准输出，验收概要写入标准错误。

验收使用独立测试账号覆盖假名错答原文与去重、起步课版本与断点、N5 至 N3 的续学与判分。v16 场景在回退步骤仍使用 v16 学员库，由已验收的过渡镜像写入。最后以候选打开该副本，确认回退写入可读，并检查完整性和外键。[发布门槛](release.md#学习库兼容层退役)

## 启动学习应用

先按前文安装锁定依赖，再准备 [已审课程包](../content-archive/README.md#从归档恢复)。在仓库根目录的 `.env.development.local` 配置容器内路径，仓库挂载为 `/workspace`。下列目录名是示例，按本机实际恢复路径填写。

```dotenv
CURVE_REGULAR_MATERIAL=1
CURVE_N5_CONTENT_DIR=/workspace/.local/curve-content/n5-r8
CURVE_N4_CONTENT_DIR=/workspace/.local/curve-content/n4-r1
CURVE_N3_CONTENT_DIR=/workspace/.local/curve-content/n3-r6
CURVE_ADVANCED_CONTENT_DB=/workspace/.local/curve-content/advanced-r19.sqlite
```

启动网页，等 `/api/health` 返回 `200` 后生成单次邀请码。

```powershell
docker compose up -d web
docker compose exec web npm run invite:create
```

在 [http://localhost:3000/](http://localhost:3000/) 选择「邀请码注册」，填入邀请码、用户名和密码，再选择学习目的、时间预算和兴趣。之后使用用户名和密码登录。`web` 的端口默认绑定宿主机回环，源码支持热更新。

SQLite 保存在 `curve_data` 卷，`CURVE_DB_PATH` 在应用容器内默认为 `/app-data/curve.sqlite`。账号、引导资料、作答事件和学习断点随卷保留。页面编译使用独立的 `next_build` 卷。项目使用 Node.js 24 的原生 SQLite 驱动。数据库打开时自动执行[编号迁移](../src/server/db-migrations)。部署到 HTTPS 时设置 `CURVE_SECURE_COOKIES=1`。

本地 Compose 的 `web` 和 `tools` 显式启用 `CURVE_CONTENT_SCOPE=trial`。直接启动时，缺省及无效配置均使用 `published`。直接启动的应用可通过 `CURVE_CONTENT_SCOPE=trial` 开启起步课和假名扩展内容。

学习接口的数据类型和日文转写位于 `src/domain/`，供服务端判分及各网页共用。浏览器侧输入绑定位于 `src/web/`。

外部客户端通过 `/api/v1` 使用同一学习服务，本地接口地址、验证示例和交互要求见[客户端接入指南](api/client-guide.md)。该指南也说明如何为联调使用独立的 Docker Compose 项目和学习库。

```powershell
docker compose logs --tail 60 web
docker compose stop web
```

每日计划按北京时间生成，先安排到期复习，再按时间预算加入新字。完成日课后，当天新到期的题可从「今日」继续复习。已作答题目从 SQLite 恢复，FSRS 分别依据认读和听辨的作答事件计算掌握量与下次复习时间。

起步期验收需使用已通过平假名出口测试的账号。从「今日」进入起步期，检查连续播放、显示假名、听写、替换、退出和重新加载。学完至少一课后，从「今日」或课程小结进入「起步课复习」，检查词汇题、限定语法产出、作答反馈、刷新后恢复和到期复习。学完「找书」课后还可验证 `ある` 的ます形接续。新建账号可单独验收邀请注册和首节平假名课。[起步期界面](ui.md#39-起步期先听)

### 首次加载与就绪检查

开发服务器关闭 Turbopack 的持久化缓存，规避重启后登录页反复整页刷新的问题。源码热更新仍然开启，重启后的首次编译可能耗时更长。 [Next.js 问题记录](https://github.com/vercel/next.js/issues/100251)

试用开发服务器默认在启动时校验 N5 至 N1。检查包括 N5 正式日课及录音、N4 课内录音指纹、N3 教学包和 N2/N1 共用的课程库。缺包或校验失败时，可在 `docker compose logs web` 查到受影响级别。就绪接口只在内容和学员库通过检查后返回 `200`。首次路由编译也计入启动等待。教学内容使用不可变版本目录，换包后重启服务。 [生产发布预检](release.md#正式课程完整性预检)

单项调试可在 `.env.development.local` 显式设置 `CURVE_REQUIRED_COURSES=N1,N2,N3` 等逗号分隔的级别列表。只做假名和内置起步课时设置 `CURVE_REQUIRED_COURSES=none`。恢复全量调试时去掉该设置。生产试用范围始终校验全部五级。

2026-12-06 在 Windows 源码挂载下，优化前本地预览的新 N2 账号保存设置用时 2.9 秒，首个 `/api/v1/study` 用时 10.6 秒。优化后用全新隔离进程、独立学员库并启用 N5 日课，实测服务端分别为 87 毫秒和 3.2 秒，首个 `/api/v1/n2-study` 为 171 毫秒。之后分别注册假名入门、N4 和 N5 账号，首次 `/api/v1/study` 为 260–384 毫秒，原课程开放条件均通过。本次隔离容器刚开始监听后，第一次首页请求的端到端用时 28.1 秒，其中含进程预热及首次开发编译。 [网页今日页](ui.md#31-今日)

### N4 分模块本地验收

先按[音频归档](../content-archive/README.md#重建-n4-素材暂存包)恢复审定录音包。以下以 `.local/n4-reviewed-media-2026-12-04` 为例，具体目录按实际恢复位置填写。

```powershell
docker compose run --rm -T tools node tools/build-n4-course.ts --media=.local/n4-reviewed-media-2026-12-04
docker compose run --rm -T -e CURVE_N4_CONTENT_DIR=/workspace/.local/n4-reviewed-media-2026-12-04 tools `
  node tools/rehearse-n4-study.ts /workspace/.local/n4-final-r7-restore/r7
```

第一条命令读取仓库的[课表](../content/n4/lessons.md)、[判分表](../content/n4/questions.md)和已复核源文，检查每个词、语法用法、辨析和场景均已编课。它逐一核对录音绑定和文件指纹，在录音包里生成 `course.json`。更新课程时提交 Markdown 或对应源文，再用命令重建本地包。

进行中的会话固定题目、判分和录音文件指纹。替换挂载包时，新的 `audio/` 目录须保留进行中会话仍在用的旧指纹文件。

第二条命令在内存 SQLite 依次完成 7 个模块。它根据正式 N5 目录预置各维度作答，检查全部必要维度完成后才开放 N4。随后用每个模块的实际学习流程检验判分、反馈、断点、场景题、音频授权及跨天复习，并核对同一账号原有的 N5 到期复习仍可继续。末尾参数指向恢复好的正式 N5 r7 教学包。

用独立容器和临时 SQLite 打开本地网页，避免验收记录混入平常使用的本地账号。

```powershell
docker compose run --rm -d --name curve-n4-preview --publish 127.0.0.1:3104:3000 `
  -e CURVE_DB_PATH=/tmp/curve-n4-preview.sqlite `
  -e CURVE_REQUIRED_COURSES=N5,N4 `
  -e CURVE_REGULAR_MATERIAL=1 `
  -e CURVE_N5_CONTENT_DIR=/workspace/.local/n4-final-r7-restore/r7 `
  -e CURVE_N4_CONTENT_DIR=/workspace/.local/n4-reviewed-media-2026-12-04 web
docker exec curve-n4-preview npm run invite:create
```

在 [http://localhost:3104/](http://localhost:3104/) 注册后选择学习起点。选「从假名入门」核对 N5 的原有引导和直接打开 `/n4` 时的前置提示。选「从 N4 开始」可从「今日」先后进入 N4 和 N5，核对两级共用当天额度并能分别续做。隔离脚本另外核对自然完成 N5 后的开放条件和 N4 全量课次。完成网页验收后运行 `docker stop curve-n4-preview`。

### N3 文字课程本地验收

全量构建包括 41 个模块、204 课、2,213 张卡和 2,313 道文字练习。首批 8 个主题模块之后编入 28 册增补词汇，并穿插 5 册汉字读音。构建器校验词形覆盖及课程引用，把文字知识点、教学卡、例句、题目和课程版本写入独立的 SQLite。简卡保留词形、读音和义项，汉字用例词练读音。 [首批课表](../content/n3/lessons.md) · [增补词汇](content-staging/n3/draft/expansion/README.md) · [汉字读音](content-staging/n3/draft/expansion/full/README.md#汉字读音分册)

如果 `curve-n3-preview` 已运行当前代码并使用下列内容库，只需运行第一条命令更新 N3。导入以事务保存课程版本，相同内容重复导入沿用同一版本。首批课次和题目标识沿用，学员可从原断点续做。

```powershell
docker compose run --rm -T tools node tools/build-n3-course.ts --database=.local/n3-content.sqlite
docker compose run --rm -d --name curve-n3-preview --publish 127.0.0.1:3103:3000 -v /workspace/.next `
  -v curve_n3_preview_data:/n3-preview-data `
  -e CURVE_DB_PATH=/n3-preview-data/learners.sqlite `
  -e CURVE_REQUIRED_COURSES=N3 `
  -e CURVE_N3_CONTENT_DB=/workspace/.local/n3-content.sqlite web
docker exec curve-n3-preview npm run invite:create
```

使用现有预览账号登录 [http://localhost:3103/](http://localhost:3103/)。新账号凭邀请码注册并保存学习设置。进入「今日」的「N3 文字课程」后，可在课程列表查看全部模块并按进度学习。首课可验证假名、文字作答、反馈及刷新续学。预览使用独立的 Next 编译目录，账号及进度保存在 `curve_n3_preview_data` Docker 卷中，重新创建预览容器后可继续使用。

`CURVE_N3_CONTENT_DB` 由本地开发服务读取。生产邀请试用使用独立的已审文字包和只读挂载。 [N3 文字课程发布](release.md#n3-文字课程包)

### N2 和 N1 文字课程本地验收

r19 全量增补已在隔离学员库逐题验收。以 r18 为基线分册加入 3,464 张卡及对应练习，其中核心 1,113 张、选修 2,351 张。验收走过 N2 的 2,331 道题和 N1 的 3,742 道题，并覆盖默认核心、选修开关与断点恢复、跨级共享预算、次日续学和 r18 升级及回退。r19 预览使用原学员卷，切换前已做 SQLite 在线备份；回退时用同一学员卷将内容路径挂回 `development-r18.sqlite`。 [r19 内容包与重建](../content-archive/advanced/README.md#r19-全量词汇增补开发包)

```powershell
docker compose run --rm --pull never --no-deps -T tools node tools/rehearse-advanced-study.ts `
  .local/advanced-n2-n1/development-r19-final.sqlite `
  .local/advanced-n2-n1/development-r18.sqlite
```

r18 开发预览在 r17 课包上增加 457 张已审选修词卡、58 节短课和 457 道题。词义识别题的中文选项取自已审义项，读音题沿用审定的平假名答案。选修默认关闭，开启后在各级核心课后显示。独立学员库逐题验收共 2,609 道题，并核对了关闭暂停、恢复选修断点、核心完成度、跨级共享预算和次日续学。预览切换沿用原学员卷，切换前做了 SQLite 在线备份。回退时把内容路径挂回切换前的 `development-r14.sqlite` 并重启预览。 [r18 包与重建](../content-archive/advanced/README.md#r18-选修词汇首批开发包)

```powershell
docker compose run --rm --pull never --no-deps -T tools node tools/rehearse-advanced-study.ts .local/advanced-n2-n1/development-r18.sqlite
```

文字内容包 r14 收录 N1 词汇第 01–16 册、汉字第 01–07 册及一题跨级重组，共 93 课、921 张卡、700 道题。N2 收录词汇第 01–09 册、汉字第 01–02 册及三道补题，共 57 课、681 张卡、528 道题。内容库保存教学卡、例词、材料、题目和审定出处。两级使用同一学员库、课次断点和跨级复习预算。构建 r14 前将 r13 归档解包到命令中 `--copy-from` 对应的路径。 [r14 清单](../content-archive/advanced/manifest-r14.json) · [解包及历版清单](../content-archive/advanced/README.md)

```powershell
docker compose run --rm -T tools node tools/build-advanced-courses.ts `
  --db=.local/advanced-n2-n1/development-r14.sqlite `
  --n3=.local/n3-r5-delivery `
  --n4=.local/n4-reviewed-media-2026-12-04/course.json `
  --copy-from=.local/advanced-n2-n1/development-r13.sqlite
docker compose run --rm -T tools node tools/rehearse-advanced-study.ts .local/advanced-n2-n1/development-r14.sqlite
docker compose run --rm -d --name curve-advanced-preview --publish 127.0.0.1:3102:3000 `
  -v /workspace/.next -v curve_advanced_preview_data:/advanced-preview-data `
  -e CURVE_DB_PATH=/advanced-preview-data/learners.sqlite `
  -e CURVE_REQUIRED_COURSES=N5,N4,N3,N2,N1 `
  -e CURVE_ADVANCED_CONTENT_DB=/workspace/.local/advanced-n2-n1/development-r14.sqlite `
  -e CURVE_N3_CONTENT_DIR=/workspace/.local/n3-r5-delivery `
  -e CURVE_N4_CONTENT_DIR=/workspace/.local/n4-reviewed-media-2026-12-04 `
  -e CURVE_REGULAR_MATERIAL=1 `
  -e CURVE_N5_CONTENT_DIR=/workspace/.local/n5-teaching-r8-drink-cue web
docker exec curve-advanced-preview npm run invite:create
```

在本地预览注册后选择 N4 至 N1，「今日」以所选级别为主课。已挂载的较低级别可在设置里开启补学。预览同时启用正式 N5 日课。完成 N2 八个基础主题模块后可以进入 N1，并继续学习 N2 词汇和汉字增补课。N1 增补词汇课排在 N1 八个基础主题模块之后。有 N3 结业记录的学员可以接着学 N2。开发内容库在非生产运行模式下显式挂载。内容更新写到新路径，回退时换回上一版内容库并重启，沿用原学员库卷。 [本地预览](http://localhost:3102/) · [API 与入口](api/client-guide.md#n2-和-n1-文字课程)

r5 实测 93 课、992 道题，隔离网页走完 N1 词汇第 01 册首课的五道题，包含「委託」的假名输入。r4 与 r5 切换已验证旧课及新增课断点，r5 内容库重导新增 0 条，SHA-256 一致。

r6 实测 105 课、1,044 道题，隔离网页走完第 05 册第 3 课的五道题，包含「口頭」的新增选义题。r5 与 r6 切换已验证旧课及新增课断点，r6 内容库重导新增 0 条，SHA-256 一致。

r7 实测 117 课、1,092 道题。独立网页走完第 09 册首课并检查「早急」的「さっきゅう」判分。r6 与 r7 切换保留两级会话、历史事件和旧课断点。

r8 实测 129 课、1,140 道题。独立网页走完词汇第 13 册首课四道题，含「反応」的「はんのう」输入判分，验证刷新续学和下一课开放。r7 与 r8 切换保留两级会话、历史事件和词汇第 09 册课内断点。

r9 实测 135 课、1,164 道题的投放与判分、两级共用预算、22 道跨级复习题去重和次日续学。独立网页走完 N1 汉字第 02 册第 3 课的四道题，含「徹底」选择题和「罰則」假名输入，验证重复提交和刷新续学。用学员库在线备份副本验收 r8 与 r9 切换，核对两级原会话、历史事件和词汇第 13 册课内断点。r9 重导新增 0 条，SHA-256 一致。

r10 的学习服务跑完 150 课、1,224 道题，核对跨级复习、共用预算和次日续学。隔离网页走完 N1 汉字第 03、07 册及 N2 汉字第 02 册各一课，共 12 题，含「隔離」选择、「苛立つ」假名输入和提交后刷新续学。五级课程接入同一复习队列实测 12 题，核对共用知识点的去重。加载已审 N4、N5 教学包的 486 项应用测试全部通过。

以开发学员库在线备份演练 r9 → r10 → r9 → r10，验证 N1、N2、N3 原课断点和新增 N1 课作答均可续接。挂载 r10 后复核原账号、资料、历史事件及会话，SQLite 完整性及外键检查通过。回退时切回 `development-r9.sqlite` 并重启预览，沿用原学员卷。 [N2 全级清点](content-staging/n2/full-acceptance.md) · [N1 全级清点](content-staging/n1/full-acceptance.md)

r11 实测 150 课、1,228 道题的完整投放和判分，跨级复习去重、共用预算和次日续学均通过。四道补题逐题验收了 r10 → r11 → r10 → r11，旧课断点、已完成课、新题反馈和作答均保留。用本地学员库在线备份演练后，沿用原学员卷切换日常预览。回退时挂回 `development-r10.sqlite` 并重启预览。 [r11 内容包与校验](../content-archive/advanced/README.md#r11-正式文字包) · [外审结案](reviews/2026-12-06-n1-n2-r10-full-acceptance-response.md#差异复审结案)

r12 更新 N1、N2 的讲解、题面和反馈。r11 及更早开发版的课内断点已实测续做，判分和事件仍按原会话记录。两级 150 课、1,228 道题的投放和判分通过，重导新增 0 条，压缩包解包后摘要一致。日常预览沿用原学员卷，并在切换前在线备份。需要回退时挂回 `development-r11.sqlite` 并重启预览。 [r12 内容包与校验](../content-archive/advanced/README.md#r12-学员文案修订) · [关于页](https://curve.ku10.com/about#course-sources)

r13 复核了学员可见的题源编号，独立解包与两级 1,228 道题的投放和判分通过。排序题显示字母输入，进度按学员起点呈现。 [r13 内容包与校验](../content-archive/advanced/README.md#r13-学员讲解复核) · [进度导航](ui.md#21-导航)

r14 修订四道题的中文选项。隔离验收核对 r11、r13 旧课和跨级复习，选项按已保存的顺序显示新文字，正答和干扰项分别通过判分验证。两级共 1,228 道题全量演练通过。 [r14 内容包与校验](../content-archive/advanced/README.md#r14-中文选项修订) · [选择题制作规则](content-production-guide.md#选择题的题干与选项)

r16 开发候选从已上线的 r15 读音包修订 10 处学员文案。解包后将 `CURVE_ADVANCED_CONTENT_DB` 指向 r16 SQLite，可使用上面的演练命令在独立内存学员库验收。150 课、2,152 道题和 r15 与 r16 双向续学已验证。 [r16 解包与重建](../content-archive/advanced/README.md#r16-学员文案修订候选)

r17 开发候选在 r16 基础上修正「思い込む」的词性。两级课程版本相同，独立内存学员库的 150 课、2,152 道题判分与次日续学已演练。 [r17 解包与重建](../content-archive/advanced/README.md#r17-学员文案修订候选)

高级选修使用学员库 v18。已有账号开关默认为关，旧客户端省略字段时保存原选择。N2、N1 选修断点写入 `formal_study_elective_sessions`，旧课断点继续读取原表。验收使用独立学员库，覆盖默认只学核心、开启选修、关闭暂停和重新开启续做。 [客户端契约](api/client-guide.md#n2-和-n1-文字课程)

用旧 N3 开发卷的 SQLite 在线备份做隔离验收。副本从 v14 升到 v16，保留三份账号资料、三条历史事件和三条 N3 会话，三条会话都实际续做。卸载高级内容包后仍可续做 N3，重新挂载后恢复原 N2 会话。副本的完整性及外键检查通过。

词汇送审稿用 `node tools/build-advanced-courses.ts --check-supplement=N2/01` 校验，汉字稿用 `--check-kanji-supplement=N2/01` 校验。外审通过后，在该级 `supplements/approved.json` 登记册次 `volume`、仓库相对路径 `receipt`、稿本 `sourceSha256` 和回执 `receiptSha256`。汉字条目另记 `kind: "kanji"`。两份 Markdown 的 SHA-256 按 UTF-8、LF 计算。原模块单独补审的题，使用七列表格，在第七列「外审回执」指定 `docs/reviews/` 下的 Markdown 文件。题目记录随库保存本题回执，原六列表沿用模块回执。

### N5 全量日课验收

在 `trial` 设置 `CURVE_REGULAR_MATERIAL=1` 并挂载 r7 正式教学包。从「今日」进入「N5 日课」，地址为 `/regular/study`。日课使用本地的已审教学内容和录音。实时阅读另用下节的百炼配置。[教学覆盖](content.md#n5-日课接入)

```powershell
docker compose run --rm -T -e CURVE_N5_CURRICULUM_CHECK_DIR=/workspace/.local/n5-teaching-content-2026-12-03-r7 tools `
  node --test tests/n5-study-curriculum.test.ts
docker compose run --rm -T tools node tools/rehearse-n5-study.ts .local/n5-teaching-content-2026-12-03-r7
```

覆盖检查逐项读取教学库，核对参考词形和读法、参考句型、练习答案及 12 份听读所需的全部前置。全量日课演练只使用内存学习库，以合成学员检查平假名与核心课门槛、首日 20 分钟预算、实际判分入库、跨天复习、资料开放和 12 份听读解锁。首日后提高演练账号的预算来缩短验证时间。r7 演练写入 3,236 次独立作答，含 72 次到期复习，覆盖全部 1,327 个知识点、36 份参考资料、12 段录音和 36 道听后自查题。

### M3 常规期阅读预览

运行时模型通过既有北京百炼工作空间调用。缺省模型为 `qwen4-max`，需要切换时在 `.env` 设置 `DASHSCOPE_MODEL`，选择该工作空间中支持严格 JSON Schema 的模型。本地 `trial` 需显式设置 `CURVE_REGULAR_MATERIAL=1`，并配置 `DASHSCOPE_HOST` 和 `DASHSCOPE_API_KEY`。重启 `web` 后生效。入口只向已通过平假名出口、已完成 25 节核心起步课的账号显示。本地验证这一门槛时需挂载已审 N5 内容包。[独立内容发布](release.md#独立内容发布) · [阅读与固定听力](mvp.md#阅读与固定听力)

本地验收用隔离课程样本检查开放条件、自由写作、分词与语法校验、重写、句框兜底、续做与次日预生成。任务恢复覆盖回调丢失、租约过期、两个 SQLite 连接争用及学习范围改变。发布镜像包含分词词典，`content:check` 验证常规期角色表和句框引用。

运行日志 `regular_material_generation` 记录模型、重写次数和兜底状态。2026-12-02 使用隔离 N5 词项实测 Qwen4-Max，单次请求生成并通过校验，返回三句正文及两道理解题。总耗时 2.67 秒，未触发重写或兜底。

2026-12-03 使用已审 r3 内容包联调复习、阅读、两道理解题、修改式产出、当天小结和次日材料。联调用隔离学习库及固定模型回复。另用真实 Qwen4-Max 实测出行句型，1.81 秒返回两句和两道理解题，包含目标用法「手段で」，未触发重写或兜底。

本地发布候选 `curve-web:7d0da226dda8` 与当时的生产镜像 `curve-web:487b4a5c25de` 使用同一个 r3 只读教学包及隔离学习卷完成升级、回退和再升级。实际 HTTP 请求验证了旧课断点、第 26 课播放、第一份固定听力的学习门槛及回放权限。回退期间的作答和第 26 课断点在再升级后均保留。试用和正式内容范围各 250 项测试通过。

理解题询问指代及人物、地点、物品间的关系。新材料采用更新后的题目，已开始的课次沿用原题和选项。SQLite 课次仍保留早期预览用的 `audio` 和 `visible` 列，供旧预览数据库兼容；阅读流程与学习事件均以正文和作答为准。[阅读事件](architecture.md#31-事件event)

阅读练习试点沿用相同的试用范围、模型配置和账号门槛。只有当前材料关联的讲解正文与起步课确认批次中的指纹一致时，才显示对应的批改或追问入口。产出一稿只给修改提示，修改一次后显示参考和审核讲解。每份材料可就一个审核过的知识点追问一次。答错的首稿和修改稿随作答事件保留原文，自由追问只记录结果类别。阅读可直接完成。[确认批次](reviews/n5/starter-import-approved.json) · [试点指纹](../content/regular-practice-approvals.json)

2026-12-02 用「名词＋です」的隔离样例实测 Qwen4-Max。首稿提示、修改后显示参考、就当前讲解追问共三个请求，合计 4.61 秒，三步弱证据均写入事件日志。

```powershell
docker compose run --rm -T tools node --test tests/regular-material-scope.test.ts tests/regular-material-generator.test.ts tests/regular-material-service.test.ts tests/regular-practice.test.ts tests/structured-model.test.ts
```

#### 2026-12-02 运行时配音原型实测

在切换为阅读预览前，曾用固定词条实测百炼链路。Qwen4-Max 返回合规方案用时 2.02 秒，CosyVoice-v2 合成和下载用时 1.57 秒，生成两句材料、两道理解题和 65,691 字节 MP3。另合成带「は／を」指定实音的句子，用时 1.44 秒。录音通过本地解码，发音和音调仍待复听。[接入条件](mvp.md#阅读与固定听力)

### M3 固定听力与回放试点

试用范围启用 `CURVE_REGULAR_MATERIAL=1` 后，完成常规期门槛且学过素材所需知识点的学员，可从 `/regular` 进入 `/regular/listening`。录音播放完毕后主动显示文字。首次播放按学员、复核文本版本和录音指纹记入 `fixed_listening_played`，重复播放保留首次记录。回放只提供当前仍符合条件、与原播放记录版本一致的录音。[素材审批与开放条件](content.md#n5-固定听力试点)

使用 `node --test tests/regular-fixed-listening.test.ts` 在 Docker 容器里验证已映射的隔离学员样本，以及缺少前置映射、未学和旧版录音的门禁。r7 的 12 份正式材料由全量日课验收检查逐份解锁。[验收命令](#n5-全量日课验收)

## 手机兼容测试页

先安装依赖，再启动本机预览：

```powershell
docker compose run --rm --publish 127.0.0.1:4173:4173 tools npm run probe:mobile
```

在开发机打开 `http://127.0.0.1:4173/`。手机连接、输入法设置和测试步骤见[手机输入与音频实测](mobile-verification.md)。

## 生成 Open JTalk 对照音频

可以使用 [Open JTalk 声库](../content/audio/kana/NOTICE.md) 生成首发音色的对照录音。安装依赖后运行以下命令。

```powershell
docker compose build audio-tools
docker compose run --rm audio-tools npm run content:audio
docker compose run --rm tools npm test
```

镜像从 Debian 的签名软件仓库安装 Open JTalk、词典、声库和 LAME。脚本校对引擎音素，音频写入本地忽略目录 `.local/open-jtalk-kana/`。课程和普通测试从 `content/audio/` 读取试听定稿。现用音频的合成流程见[内容文档](content.md#n5-批量配音)。

## 环境约定

- 默认用 Docker Compose 运行前后端、测试和数据库相关操作。挂载本地源码以支持热更新，为 `node_modules` 使用独立容器卷。开发流程不依赖宿主机安装 Node.js 或 npm。
- 调试时发现 Docker 或项目容器未启动，可以自行启动，也可以暂停依赖该环境的工作并请用户操作。启动后确认相关服务就绪，再继续开发或测试。
- 配置和启动步骤随代码一起维护。密钥禁止入库，示例配置仅使用占位值。
- 清空开发数据卷前，先征得用户确认。
