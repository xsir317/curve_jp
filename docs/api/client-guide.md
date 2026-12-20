# Curve 客户端接入与交互

本文面向受邀开发 Curve 原生客户端的团队。Curve 服务端负责学习资格、判分、调度、进度和内容权限。网页版和原生客户端使用同一账号，从同一课次续学。示例使用本地 v1，线上部署状态见发布记录。 [OpenAPI 规范](openapi.yaml) · [外观约定](client-appearance.md) · [原生客户端待整改问题](native-client-review.md) · [发布记录](../operations.md#curve)

Android 和 Apple 客户端需同步 2026-12-11 的 Web UI 交互，验收状态以原生交接清单为准。 [本轮同步与验收](native-client-review.md#2026-12-11-原生-ui-同步)

## 联调环境与会话

- **生产服务地址统一使用 `https://curve.ku10.com`。** `curve.pbpacer.com` 在过渡期使用 301 跳转并保留路径及查询参数。已有客户端请提前把生产地址切换到新域名，API 请求和媒体地址解析均使用新地址。切换后请用原账号重新登录，学习进度随账号保留。
- 学习请求使用同一服务地址下的 `/api/v1`。健康检查使用 `/api/health`，返回 `503` 时服务尚未就绪。播放地址由数据响应提供，使用服务地址解析返回值，保留路径和查询参数。 [本地就绪检查](../development.md#首次加载与就绪检查)
- 使用维护者提供的联调地址与测试邀请码，或按照[本地开发文档](../development.md#启动学习应用)自建。已有本地开发库时，为开发文档中的各条 Compose 命令加上 `-p curve-client-dev`，使依赖、服务和数据卷属于独立项目。默认端口 `3000` 绑定环回地址，同时运行两套时需在本机选择不同的测试端口。
- `GET /api/v1/session` 返回当前 `account`，未登录时为 `200` 和 `{"account":null}`。`POST` 支持 `register`、`login`、`logout`。注册成功为 `201`，登录和登出成功为 `200`。接受服务端的 `Set-Cookie`，用原生 HTTP 客户端的 Cookie 管理器保管 `curve_session`。受限录音请求也使用该会话。正式 HTTPS 部署会设置 `Secure`，Cookie 还带有 `HttpOnly` 和 `SameSite=Lax`。
- JSON 写操作使用 `Content-Type: application/json`，单次请求体上限 16,000 字节。客户端按规范构造对应操作的字段，并接受兼容更新新增的可选响应字段。需要破坏兼容的变更通过新接口版本发布。原生客户端按普通 HTTP 会话访问。如请求自带 `Origin`，其主机和端口需与接口一致。
- 测试账号仅用于联调。文档描述的会话用于受邀合作测试，真实用户接入方式由 Curve 维护者另行确认。日志和报错反馈中省略密码、邀请码和 Cookie。

## 快速验收

新签发的邀请码为 8 位字母或数字，输入时不区分大小写。此前签发且尚未使用的长邀请码仍可兑换。客户端应接收完整邀请码，避免按固定长度截断。

以下示例使用本机 PowerShell。先按[安装说明](../development.md#安装与校验)安装依赖，再按[启动说明](../development.md#启动学习应用)配置课程包。只跑下列假名接口示例时，可按启动说明启用轻量模式。网页和客户端应指向同一测试库。

```powershell
docker compose up -d web
docker compose exec web npm run invite:create
```

录入上一步生成的测试邀请码，并设置一个仅供验收的密码。

```powershell
$base = 'http://127.0.0.1:3000'
$cookieJar = [System.IO.Path]::GetTempFileName()
$credentials = @{
  action = 'register'
  inviteCode = Read-Host '测试邀请码'
  username = Read-Host '新测试用户名'
  password = Read-Host '测试密码'
}

function Invoke-CurvePost($path, $body) {
  $result = $body | ConvertTo-Json -Compress -Depth 8 |
    curl.exe -fsS -b $cookieJar -c $cookieJar -H 'Content-Type: application/json' --data-binary '@-' "$base$path"
  if ($LASTEXITCODE -ne 0) { throw "Curve request failed: $path" }
  $result | ConvertFrom-Json
}

try {
  Invoke-CurvePost '/api/v1/session' $credentials
  Invoke-CurvePost '/api/v1/profile' @{ goals = @('hobby'); minutes = 20; domains = @() }
  $started = Invoke-CurvePost '/api/v1/study' @{ action = 'start'; mode = 'daily' }
  $question = $started.state.lesson.question
  if ($question.audio) {
    $audioUrl = [Uri]::new([Uri]$base, $question.audio).AbsoluteUri
    curl.exe -fsS -b $cookieJar -H 'Range: bytes=0-15' -o NUL -w "audio HTTP %{http_code}`n" $audioUrl
    if ($LASTEXITCODE -ne 0) { throw 'Curve audio request failed' }
  }
  # 新账号的首个 learn 步骤用无答案的操作确认已看。
  if ($question.kind -eq 'learn') {
    Invoke-CurvePost '/api/v1/study' @{
      action = 'answer'
      questionId = $question.id
      responseMs = 1500
    }
  }
  curl.exe -fsS -b $cookieJar "$base/api/v1/study"
} finally {
  Remove-Item -LiteralPath $cookieJar
}
```

使用相同用户名和密码在网页版另行登录。确认「今日」显示同一个学习断点，在网页完成下一题，再由客户端读取 `GET /api/v1/study` 和 `GET /api/v1/progress`。客户端播放器验收还需实际听完音频，并在受保护资源上确认分段播放和会话传递。

## 学习入口与状态

接口中的 ID、步骤版本、正确项和解锁条件以当前响应为准。重新打开页面、切换设备或恢复网络时先读取状态，更新后再操作。

首次确认学习起点时随 `POST /profile` 发送 `startingLevel`。在设置里调整已确认的起点时改用 `changeStartingLevel`，两字段只能发送一个。可选 `beginner`、`N5`、`N4`、`N3`，启用对应的已审文字包后可另选 `N2`、`N1`。保存其他资料时可以省略这两个字段，旧客户端重复提交的 `startingLevel` 也会保留已选起点。读取账号资料时用 `profile.formalStartingLevel ?? profile.startingLevel` 显示实际起点。N3 至 N1 的实际起点由 `formalStartingLevel` 返回，同时用 `startingLevel: "N4"` 兼容旧版。未确认的账号沿用假名入门路径。

设置可在 `POST /profile` 发送 `includeAdvancedElectives: true` 或 `false`，用于同时开启或关闭 N2、N1 的选修词汇。省略字段保留原选择。`GET /session` 和保存后的响应只在开启时返回 `profile.includeAdvancedElectives: true`，客户端用 `profile.includeAdvancedElectives === true` 显示开关。保存后重新读取打开的 N2、N1 目录及今日复习状态。

按 `GET /study` 的 `n5StudyEnabled` 至 `n1StudyEnabled` 显示相应入口。学员自选 N4 至 N1 时，「今日」以所选级别为主，并跳过起步期及起步课复习。较低级别默认关闭，需要在「设置」逐级选择。`POST /profile` 的 `supplementalLevels` 替换所选级别，空数组全部关闭，省略保留已保存的选择。关闭后暂停该级新学、续做和复习，重新开启后可继续。较高级按已有进阶条件开放。假名入门账号通过平假名测试和核心起步课后进入 N5 日课。

| 入口 | 接口与呈现 |
| --- | --- |
| 今日与设置 | `GET /session` 读取账号及资料，`POST /profile` 写学习目的、时间和兴趣。使用 `GET /study` 读取待复习与待新学量、当前课次、出口及阶段能力。只有开启学习活动时才展示活动数据，今日活动可由 `GET /progress?view=today` 读取。 |
| 学习总览 | `GET /progress` 读取各阶段、掌握量、活动以及可复习信息。扩展字段 `formalStudy` 提供正式课程经过独立作答验证的分维度表现。 |
| 平假名与片假名 | `GET /study`、`GET /katakana` 读取各自状态。开考、续学和判分见[假名课次与测试](#假名课次与测试)。 |
| 五十音图 | `GET /kana` 无需登录。按 `basic`、`marked`、`nasal` 展示清音、浊音及半浊音、拨音。保留 `cells` 的空格位置，每格展示平假名、片假名、字源和读音。出现 `inputKey` 时另标为键入方式，使用 `audio` 播放。 |
| 起步课 | `GET /starter` 读取资格、进度与当前课次，按步骤类型呈现先听、对照、练习、讲解和小结。推进、重读、查阅和作答使用最新的 `lessonId`、`version`。听写忽略标点差异，作答提交学员的原始输入，判分由服务端处理。 |
| 起步课手册、复习、回放 | `/starter-concepts` 读取讲解与自查并保存阅读记录。`/starter-review` 恢复到期复习、呈现作答或掌握声明。`/starter-replay` 读取已开放的回放，完整听完起步课对话后提交原样的录音列表。 |
| N5 日课 | `GET /n5-study` 按 `phase` 显示从锁定、可开始、进行中到已完成的状态。答题使用当前 `sessionId`、`questionId`，揭晓和继续使用当前 `stepId`。提示与参考答案按返回的反馈展示。 |
| N4 课程 | `GET /n4-study` 返回模块、课次状态和续学位置。根据 `newStudy` 和课次状态开放同路径 `POST` 的 `start`，提交当前 `lessonId`。 |
| N3 文字课程 | `n3StudyEnabled: true` 时，在「今日」显示入口。通过 `GET /n3-study` 读取模块和续学状态，按下节的文字课程动作提交。 |
| N2、N1 文字课程 | 在 `n2StudyEnabled` 或 `n1StudyEnabled` 为 `true` 时显示入口。用 `/n2-study` 或 `/n1-study` 读取课次和提交动作。 |
| 正式课程到期复习 | `GET /formal-review` 查看或续做正式课程的跨级复习。使用 `due` 显示今日可安排项数。按模块进行的正式课程页提供「查看今日复习」。 |

`GET /study` 可在「今日」返回 `formalToday`，汇总学员已开放的 N5 至 N1 正式课。字段缺省时隐藏这份摘要。`review.available` 是常规预算内还可安排的项数，`review.outstanding` 还包括留待后续安排的到期项。`review.inProgress` 表示跨级复习或原课程内已开始的复习可续做，`review.sharedInProgress` 具体表示可在 `/formal-review` 续做。`review.extraAvailable` 表示可在统一复习页加练。`newStudyAvailable` 表示当前可开始新的学习内容，`lessonInProgress` 表示有已开的正式课可以继续。该摘要只读取计划，不预留日课或复习题。
| 常规期阅读与练习 | `/regular-material` 读取准备、可读、进行中和完成状态。`prepare` 与 `complete` 可能返回 `202`，材料准备时轮询 GET，状态改变后停止。`/regular-practice` 为当前材料提供可用的产出、修改和追问入口。 |
| 固定听读 | `GET /regular-listening/catalog` 读取已开放录音、听前预习和已播状态。预习通过 `POST /regular-listening/preparation` 提交选项。播放完整后向 `POST /regular-listening` 提交原 `materialId` 和 `version`，取得 `playedAt` 后由用户选择查看文字或自查题，再用相同标识 GET。已听完材料可以回放。 |

表中简写路径均从 `/api/v1` 开始。试用范围、学习记录和内容包共同决定当日开放项。日期和进度使用服务端返回的记录，保留原始时间戳。

进入 `step.kind: substitution` 时，若有 `sourceSentence`，先显示原句的 `text`。其中 `reading` 提供对应假名。若有 `patternHint`，先显示句型提示。随后显示 `zh` 中的替换任务。两个提示字段均为可选，同一步至多返回一个。答错后若仍处于同一道替换题，保留当前输入供学员修改或清空，重试使用响应里的最新 `version`。

句型替换可通过 `{action: "reveal", lessonId, version}` 查看答案。返回 `substitution-result` 且 `revealed: true` 时显示参考答案、录音和「完成本课」，再用最新版本提交 `advance`。服务端将查看答案记为未评分，刷新后仍显示参考答案。同一个动作在其他步骤返回 `409`。

### 内容报错

`POST /content-issues` 接受 `kind`（`audio`、`text`、`other`）及可选的 `note`、`input`。起步课提交当前 `lessonId` 和 `version`。正式课提交 `scope`（`N5` 至 `N1` 或 `review`）、当前 `sessionId` 和 `stepId`。`scope` 与展示该步骤的课程或统一复习入口对应。题面、可见的判分信息及内容版本由服务端从当前步骤取得。

- 当前练习的原始输入用 `input.draft` 发送，已提交且仍对应本题的答案用 `input.submitted`。两者都是可选字符串，各最多 600 个 UTF-16 代码单元。选择题用选项文案，学员提交了空白答案时可发送 `""`。进入下一题后清除上一题的本地输入。只有报错表单中实际预览过的内容随报错发送。
- 旧客户端可省略 `input`，服务端仍保存当前步骤快照。已经刷新或换设备且客户端无法恢复输入时，省略对应字段。提交成功返回 `{saved: true}`，新记录为 `201`，同一步同类的重复报错为 `200`。步骤已经推进时返回 `409`，应刷新当前课次后重新选择要报错的内容。
- 正式课和跨级复习的报错表单按当前步骤独立显示。同一步提交成功后保留「已记录」，作答或重试不重新开放表单。进入下一张卡或下一题时恢复空白、收起的表单。上一条报错的类别、说明、错误或迟到的提交结果都只属于原步骤。

## N3 文字课程

- 已挂载 N3 正式内容时，自选 N3、N2 或 N1，以及完成 N4 的学员可以学习，既有 N3 会话也可续做。`GET /study` 仅在当前可学时返回 `n3StudyEnabled: true`。课程已启用但学员暂未达到条件时，`GET /n3-study` 返回 `phase: locked`。课程未启用时该接口返回 `404`。
- `GET /n3-study` 读取当前状态。开始或恢复新课向同一路径提交 `{"action":"start","lessonId":"当前课次 ID"}`。旧版在同一路径发送的 `review` 可以继续使用。新的「今日复习」统一使用 `/formal-review`。
- `card` 为教学卡，词汇简卡可以有空 `examples`，中文词义提醒来自可选的 `zhTrap`。`kanji` 卡用 `title` 显示字形，用 `reading` 和 `examples` 展示例词里采用的读音。选择、读音和键入题按服务端返回的 `question.kind` 呈现。保留 `question.prompt`、可选 `question.hint` 和 `feedback.message` 的文本及换行。例如同音辨义题里的 `【】` 标记目标读音，随语境原样显示。允许界面随宽度自然换行，保持原有段落、字符和词的连写。判分后按 `session.step.feedback` 展示结果，答错后可重答，或通过 `reveal` 查看参考答案，答对或揭晓后用 `next` 继续。
- N3 r5 继续使用现有 v1 请求和响应结构。题面、选项和判分来自服务端保存的课次快照，已开始的旧版本课次可照原题续学。按当前快照展示选项的顺序并提交所选字符串。客户端只在本课次内使用收到的题目，不按 `question.id` 跨课次缓存题目或答案。学员库的历史表归档由服务端维护。
- N3 的词汇、语法和汉字读音计入正式课程的新学额度。课次断点随账号保存，认读等与既有知识点相同的能力沿用学习证据。开课条件和复习安排见[正式课程到期复习和预算](#正式课程到期复习和预算)。

## N2 和 N1 文字课程

- 两级使用与 N3 相同的课程响应和作答动作。已审文字包挂载且学员自选本级或更高级别、已完成前一级基础课程或已有本级会话时，可开始或继续本级学习。完成 N2 八个基础主题模块即可进入 N1，也可继续学习 N2 词汇和汉字增补课。未挂载返回 `404`，暂未达到条件返回 `phase: locked`。生产环境在邀请试用范围启用两级文字包。
- 网页的「今日」可先呈现已确认的 N2、N1 起点。其他入口仍随 `GET /study` 的开放状态展示，课程页按本级接口状态开始或续做。 [网页呈现](../ui.md#31-今日)
- 开启选修且该级存在低重要性词卡时，`modules` 末尾会出现带 `elective: true` 的「选修词汇」模块。该级核心课完成后，选修课依次进入 `ready`。开启选修的偏好适用两级，课次仍按各级接口学习。统计核心课进度时只计未标 `elective` 的模块。直接提交 `start` 时使用接口下发的 `lessonId`。
- 选修目录的课名带「（选修）」。同一源课的核心和选修使用各自的课次 ID，客户端直接显示返回的标题，并用课次 ID 标识条目。
- 关闭选修会省略选修模块、暂停独立选修课的断点，并停止为这些词卡安排新的复习。已提交的进度保留。已有核心课快照与已打开的复习按原步骤继续。重新开启后按 GET 返回的状态续学，常规额度及时间限制照常适用。
- 阅读题的 `question.prompt` 带原文和必要的附表，保留换行。四片段重组返回 `kind: text` 和 `inputFormat: letter-order`，用普通字母输入框接收题面指定的片段顺序并按原样提交。星位重组按 `choice` 呈现。文字课共用正式课程预算和跨级复习。
- 文字包有兼容的讲解、题面或选项文案修订时，呈现接口最新返回的文字与选项。选项作答仍提交完整字符串，服务端沿用原会话断点和判分规则。

## 正式课程到期复习和预算

- `GET /formal-review` 的 `modules` 为空数组。当前账号没有可用的正式课程时返回 `phase: locked`。当日常规计划还有可开始的项目时返回 `ready`。`due` 是可开始的项数，`outstandingDue` 包含留待后续安排的到期项。`lowImportanceDue` 表示其中低优先项的数量。`active` 时优先用 `session` 续做原计划。
- N5 至 N1 共用当天的常规复习清单。只读预览不占额度。首次实际安排正式课学习时确定范围，分级入口只取自己的部分。完成一轮后不能把清单外的到期项自动接到下一轮。当天新学已练过的同一能力即使短时到期，也不会在当天另列为复习或加练。课内巩固使用原练习步骤，直接按服务端给出的顺序推进。
- 统一复习的 `reviewCompletedToday: true` 与「今日」摘要的 `formalToday.review.completedToday: true` 都表示常规复习已完成。显示「今日复习已完成」，有剩余到期项时也保持完成提示。未开始、仍在进行或旧服务端可能省略该字段。字段缺省时沿用原有状态，不能只看 `due` 为零就认定已完成。
- 开始时向同一路径提交 `{"action":"review"}`。仍有进行中的复习时会返回原课次。复习题按 `session.step.question` 的 `kind`、`prompt`、可选 `hint`、选项和音频呈现。`session.step.question.level` 出现时表示该题的来源级别，可用作题目旁的来源标签。沿用启动或恢复该复习的接口提交后续动作。
- `extraReviewAvailable: true` 时，可在跨级复习页显示「再练一组」。学员主动点击后提交 `{"action":"extra-review"}`。没有可新开的常规项时，服务端允许每个北京时间自然日主动加练一组，估时上限取每日时间与 5 分钟中的较小值。已创建的加练也沿用同一课次快照续做。
- 混合复习中的录音使用步骤返回的 `/api/formal-review/audio/{asset}`。请求使用同一登录 Cookie，录音由当前复习步骤开放。可用 `GET`、`HEAD` 和单段 `Range`，范围请求返回 `206`，无效范围返回 `416`。
- 已可学的各级正式课程与跨级复习共用账号在北京时间当日的一份正式学习时间预算。同一知识点的同一能力只安排一次，先为已有学习记录产生的到期复习分配时间。同一能力有多级题目时，优先使用已学过的起点级题目。按当前入口返回的 `due` 展示，它们来自同一份预算。学员主动打开各级正课后才开始该级新学。同级 `review` 请求也从共享预算安排。
- 正式复习的到期时间由服务端按历史作答和词条重要性计算。客户端显示当前接口给出的 `due`、`outstandingDue` 等状态。选修偏好变更后重新读取这些字段。
- 分课学习的接口返回 `newStudy` 时，`remaining` 是正式课程共用的剩余新学额度，`nextLessonSize` 是下一课本轮可按额度预留的项数上限。一节长课可以分日学习。`timeAvailable: false` 时按服务端状态提示暂停或续做条件。
- `newStudy.continuing: true` 表示原课次已有断点。此时返回 `nextLessonSize: 0`，目录中的原课次为 `ready`，当前响应可省略 `session`。同时收到 `timeAvailable: false` 时，说明该课暂停且进度已保存，禁用该课的「继续」。后续读取课次发现时间可用时，按原 `lessonId` 发送 `start`，从同一课次的下一步继续，续学不会重复预留新学额度。 [暂停文案](client-appearance.md#手机布局)
- 正式课程的教学步骤返回 `canDeclareMastered: true` 时显示「已完全掌握」。用户确认后向当前课程接口提交 `declare`、`sessionId` 和 `stepId`，再呈现返回的新步骤。服务端会跳过针对该已掌握项的当前练习，并按掌握声明规则安排抽查。独立考查要求仍按自己的学习记录处理。

### 正式课前台计时

- 从步骤可见开始用单调时钟累计，锁屏、应用切后台、步骤离开屏幕或请求等待时暂停。回到前台在原计时上继续。发送 `answer` 时带 `elapsedMs` 和 `timing: "foreground"`。旧客户端可继续只发 `elapsedMs`。
- 教学卡、复习回顾和判分反馈在 `next`、`reveal` 或 `declare` 带 `foregroundMs`。新反馈或参考答案显示时开始下一段。直接从错题反馈重试的时长随该次作答保存。网络重试使用原请求体。单段范围 0 至 86,400,000 毫秒。
- 原生接入使用 Android 和 Apple 的前台生命周期与单调时钟，锁屏后恢复仍接续同一段。分别验收锁屏、切应用、恢复和重试。 [OpenAPI](openapi.yaml)

### 分组教学和复习

- 新建的假名和正式课会话按服务端顺序呈现整组内容，再做混排题。客户端逐步呈现当前返回的卡片或题目，并使用保存的断点、步序和选项续学。
- 假名 `/study` 和 `/katakana` 的回顾卡使用 `lesson.question.kind: learn` 和可选的 `reviewPreview: true`，沿用 `answer` 与 `questionId` 确认。N5 日课的回顾卡使用 `session.step.kind: learn`，N4 至 N1 和跨级复习使用 `session.step.kind: card`。这两类正式课回顾卡均以 `reviewPreview: true` 标识，沿用 `next`、`sessionId` 和 `stepId` 推进。正式课卡片有 `startsPractice: true` 时下一步是题，连续卡片会照常继续。
- 起步复习用 `POST /starter-review` 的 `{"action":"start","grouped":true}` 启用分组，支持可选的 `focus`。有 `session.preview` 时先展示 `preview.cards` 及可选音频，用 `{"action":"continue-preview","previewId":"<preview.id>"}` 确认。该动作返回 `{state, feedback: null}`，再显示 `state.session.question`。GET 恢复时响应为状态对象，也优先读 `session.preview`。收到过期回顾组的 `409` 时重新 GET。旧客户端省略 `grouped` 仍可开启原来的复习，在途会话照保存的步骤恢复。
- 跨日独立抽查可直接返回题目。回顾后的作答按弱证据记录，独立抽查按原判分和证据规则处理。掌握进度与到期状态以服务端返回为准。 [原生验收清单](native-client-review.md#分组教学复习与起步课参考答案)

### 正式课程作答、续学和客户端验收

- N4 至 N1 和跨级复习的 `answer` 提交 `sessionId`、当前 `stepId`、新 UUID `attemptId`、`answer` 和整数毫秒 `elapsedMs`，选项题提交响应中的完整选项字符串。N5 作答用 `questionId`，选项题提交 `option.id`，其 `next`、`reveal` 和 `declare` 仍用 `stepId`。读音和键入题提交用户确认的原始输入，转写和判分由服务端处理。
- 同一次作答超时或未收到响应时，用原 `attemptId` 和原请求体重发。学员实际重答才使用新 `attemptId`。恢复页面、换设备或收到过期状态的 `409` 时，从当前接口 GET 最新 `session`、题面、选项和反馈，按返回的断点继续。合并连续点击，写入期间忽略早于本次作答的状态响应。
- 联调分别核对新旧资料读取和锁定入口，确认跨级复习一轮可出现多个来源，重复开始能回到同一课次，恢复后仍看到原题和相同顺序的选项。验证普通预算用完时显示延期提示，`extraReviewAvailable: true` 时能主动加练，已完成加练的当天不再提供新组。
- 用既有 N3 课次切换设备并完成原题，再从新的课次验证日文段落、`【】`、无空格假名语境及反馈。也覆盖 POST 已写入但响应丢失时的重复提交、答错后的主动重答、过期步骤 `409` 后的恢复，以及受保护复习音频的登录态和 Range 播放。

### 正式课程能力进度

`GET /progress` 可返回 `formalStudy.dimensions`，每项包含能力名 `dimension`、已有独立作答的知识点数 `assessed` 及其中当前掌握数 `mastered`。同一知识点的同一能力只计一次，掌握声明和提示后作答不计入。`comparison` 出现时，在同一批同时考过两种能力的 `comparable` 项中，`weakness` 比 `strength` 少掌握 `fewer` 项。进度页及复习完成后给出真实日语输入的提示，并链接到日语影视推荐。 [界面约定](client-appearance.md#手机布局)

选择 N5 至 N1 的学员收到 `formalStudyLevel`，与 `profile.formalStartingLevel ?? profile.startingLevel` 一致。`formalStudy` 统计该级别的作答，尚无独立作答时省略，`phases.starter` 返回 `null`。进度页显示所选级别，收起假名入门、起步课和相应的复习时间。选择 N5 时保留 N5 分类评估。假名入门仍显示阶段进度，正式课能力汇总可合并跨级证据。五十音图供各级学员查阅。 [网页导航](../ui.md#21-导航)

## 假名课次与测试

- 平假名使用 `/study`，片假名使用 `/katakana`。片假名单元按服务端返回的 `enabled` 和 `eligible` 开放。已有 `lesson.question` 时优先续做。达到 `progress.levelReady`、尚未通过且没有进行中题目时，显示对应的测试入口。
- 开考提交 `{"action":"start","mode":"exit"}`。资格达到后可以开始测试。日课预算用完、刷新、换设备或跨日时，未完成的测试仍从原题继续，直到交卷。提交期间暂停状态刷新，取消或忽略在本次写请求之前发出的 GET。从 POST 返回的 `state.lesson` 读取实际课次和首题。响应为 `429` 时保留入口、显示等待提示，并按 `Retry-After` 重试。收到 `409` 时展示状态提示并刷新资格。
- `read`、`listen`、`word` 和 `exit` 题提交 `answer`、当前 `questionId` 和 `responseMs`。HTTP `200` 的 `feedback.correct` 给出对错。保留原题和输入展示反馈，并锁定已提交的输入。服务端已经保存作答并推进，点「下一题」时在本地展示 `state.lesson.question`。没有下一题时，测试显示「查看结果」并读取 `state.exitResult`，日课显示「查看小结」。记录本次课次的 `mode` 以区分两种结束状态。
- `learn` 步骤确认后根据新状态继续，反馈为 `null`。`contrast` 选择题可以沿用网页版的行为，答对时简短确认后进入下一题，答错时展示参考答案并等待学员继续。用「不知道」交卷时可省略答案。退出后重新进入或换设备时使用 GET 返回的续学位置。
- 平假名和片假名分别以各自的 `exitResult.passed` 显示测试结论。每场 20 题答对至少 18 题通过，用时只记录。对应的 `progress.kanaGraduated` 为真时，从自动日课和到期复习中移除该套假名单字。平假名的 `progress.exitPassed` 和 `starterEnabled` 均为真时可进入起步课。可选字段 `starterReviewEnabled` 为真时显示起步课复习入口。

### 假名日课预算

- GET 状态和写请求返回的 `state` 均可包含 `kanaBudget`。使用 `remainingSeconds` 显示当天普通假名课次还可分配的预估秒数。预算按北京时间归档，计入两套假名当日已排的练习、跨天课次在当天完成的步骤，以及当天已答的考试题。每种步骤按排题所用的估时折算，`responseMs` 仍用于记录作答用时。
- `exhausted` 为真且没有进行中题目时，显示「今天练到这里」。普通 `start` 在预算用完时返回 `200` 和当前状态，`state.lesson.question` 表示是否有题可继续。普通开课的请求省略 `mode` 或显式使用 `daily`。
- `extraReviewAvailable` 为真时，提供「再练一组」入口。学员主动点击后发送 `{"action":"start","mode":"extra-review"}`，每批安排到期复习，按学员设定时长与五分钟中的较小值估时。新创建的加练课次返回 `lesson.mode: daily`。该套假名已有进行中题目时优先续做原课次。加练条件发生变化时仍返回 `200`，按最新的 `lesson.question` 和入口标记展示。
- 平假名通过、预算用完且起步课已开放时，结果页将「今天先到这里」作为主操作，将「去开始第 1 课」作为次要操作，后者进入起步课页面。学员也可从「今日」进入起步期。起步课沿用[独立开课规则](#访问频率与每日学习上限)。

## 访问频率与每日学习上限

- 课内例句、讲解和录音按登录和学习资格开放。直接访问音频地址也需要同一个会话。五十音图和图上的单音继续公开。沿用服务器返回的当前入口和资源地址。
- 学习 JSON 接口按账号共享速率，网页、原生客户端和旧路径合用。初始规则允许短时间连续发送 12 次，此后每秒恢复 1 次额度。课内音频单独计量，允许 48 次突发请求，此后每秒恢复 3 次额度。每滚动 60 秒最多获取 24 段不同的课内录音，同一录音重听或分段播放只算一段，`HEAD` 只计请求频率。生产代理还对同一来源的请求设有较宽的上限。
- 起步课的核心课和选修共用每日五课上限，按北京时间的完成日期计入。正式课程共用每日新学额度，起步每 2 分钟安排 1 项，向下取整，最多 40 项。有足够的前台样本后按周调整。固定长课逐日预留可学部分，时长或新学额度不足时按 `newStudy.timeAvailable` 和课次状态显示。 [正式课程到期复习和预算](#正式课程到期复习和预算)
- 客户端建议合并同一操作的连续点击，答案提交和继续各只保留一个在途请求，同一页面共用状态查询和轮询。停止批量预取课内录音，按用户实际播放需要加载。任一请求收到 `429` 后，暂停同类请求至少 `Retry-After` 指明的秒数，保留当前题目、输入和播放上下文。提示用户何时可以重试，写入请求按原流程确认状态后恢复。

## 作答、播放和反馈

- 文字阶段支持英文罗马字输入与假名预览，也可使用系统日文输入法。候选词确认与回车提交是两个动作，输入法处于组字或候选确认时不提交。预览可将 `xa`、`xya`、`xtu` 显示为「ぁ」「ゃ」「っ」，片假名长音可用 `-` 输入。提交用户确认后的原始作答，由服务端做转写、答案匹配和判分。
- 每次编辑都按当前完整输入刷新罗马字预览，保留原始输入。`nin` 和 `ninn` 都转写为「にん」，片假名预览显示「ニン」。继续输入 `a` 得到 `nina` 时，预览更新为「にな」。五十音图中以 `reading` 提示读音，用 `inputKey` 标明 `wo`、`di`、`du` 等字形输入方式。服务端在单字认读和听辨时接受对应同音字形，整词、辨音选择题和阶段测试按转写后的假名拼写匹配。
- 前台只显示学习环节与必要进度，反应时间在后台从题目显示到提交计为整数毫秒，按各接口字段使用 `responseMs` 或 `elapsedMs`。发送期间禁止重复操作。用户返回今日、重新登录或切换设备后，根据最新状态继续。
- 正式课单字读音题按服务端反馈判定。若当前例词由目标字和后续假名组成，且读音能按例词拆分，服务端也可接受完整词读音。客户端保留原输入，揭晓时显示目标字主答案，不根据参考答案自行重判。
- 起步复习和正式课词汇产出题可返回 `consonantHint`。服务端以目标词主读音的罗马字首字母及后续辅音生成小写提示，如 `あそこ` 对应 `ask`。纯元音或缺少可靠读音时省略。空输入框以占位文字展示，不作为输入、答案或判分依据。缺省时照常作答。
- 正式课题目带 `targetExpression: true` 时，提示用本课词汇或语法作答。复习时提示回忆本题所练的表达。起步课句型替换及复习的 `produce`、`grammar-production` 同样处理。未命中时只说明与目标表达不一致，其他说法也可能成立。继续按原反馈决定能否重试、查看答案或继续，不提前展示答案。
- 区分提交失败和答错。答错是成功响应中的反馈。起步复习、正式课练习和跨级复习提交后，在同一题面保留原题与本人作答，包括文本原文和已选选项，并呈现服务端给出的判分、参考和提示。提供当前步骤允许的继续、重试或查看答案动作，换题时清理旧作答。参考答案的显示时机随步骤变化。
- 用可见的「播放」发起音频。课程内可控录音统一使用可访问的播放控件，包括 N5 例句和固定听力，提供正常播放、慢速 `0.75×`、播放状态、暂停和从头重听。同屏只保留一段正在播放。播放被系统阻止、网络中断或资源失效时应有可见的重试入口。播放序列以最后一段真正结束为完成。
- 桌面学习流程在当前步骤可推进时支持 `Enter`，选择题用 `1`–`4` 选择对应选项，有可重播音频时用 `R`。进入新键入题时，首次可编辑的答题框获得焦点。文本输入和输入法组字时保留原输入行为，可交互控件获得键盘焦点时优先响应原有的 `Enter` 激活行为。快捷键提示只在桌面端显示。 [桌面键盘流](../ui.md#22-一节之内)
- 音频 URL 从接口读取，可能是 `/audio/…`、不带前导斜杠的 `audio/…`，或既有的受保护 `/api/…/audio/…`。统一相对服务根地址解析并保留参数，播放器使用同一个登录会话。服务支持 `GET`、`HEAD` 和单范围 `Range`，部分响应为 `206`。部分学习环节对成功的音频 GET 记录服务端交付凭据，开始播放或仅探测 HEAD 也不能代替固定听读和起步课的实际播完提交。
- N5 新作答使用新 UUID `attemptId`。网络失败且需要重发同一次作答时，保留原 `attemptId`、题目、答案与耗时。其它写请求结果不明时优先重新 GET，确认状态后继续。常规阅读准备期间显示可返回的等待状态，前台可参考网页每三秒查询一次，离开页面时停止轮询。

### 拨音分界

- 读音题和允许假名作答的键入题始终提交原文。网页只按输入预览并举例说明分隔方式，提交前无需向服务端试探读音。半角单引号和手机常见的 `’`、`‘`、`＇` 可明确分隔，例如 `man'ichi`。
- 服务端优先按常规转写判分。词中元音或假名后，遇到 `n` 或 `nn` 接元音或 `ya/yu/yo` 时，还可按「ん」与后一个音分开。三个 n 可按「ん」加な行或其拗音切分。仅当转写后完整读音匹配时接受。因而 `manichi`、`mannichi` 都能答对「万一」，`annai`、`sannin` 也仍可答对「案内」「三人」。直接键入的「まにち」不改读，选择和精确匹配题不变。
- 仅在兼容切分命中后说明本题按哪个完整读音判对，明确原预览与本题读音不符并给出分隔拼法。正式课与跨级复习随正确反馈的 `message` 返回。起步课和假名阶段可根据本人原始作答与答对后已给出的读音显示说明。无需新增请求或答案字段。

## 错误呈现

服务端业务错误使用 JSON `{"error":"…"}`。按 HTTP 状态、当前接口和重新读取的业务状态选交互分支，`error` 用于展示给学员。代理错误、连接中断和请求取消可能没有 JSON，界面应保留通用恢复提示。

| 状态 | 客户端处理 |
| --- | --- |
| `400` | 参数、请求体或注册资料无法通过校验。保留用户输入，核对本操作的字段并提示修正。 |
| `401` | 登录失败时保留登录表单，受保护请求遇到该状态时请学员重新登录。会话检查也可能用 `200` 的 `account: null` 表示当前未登录。 |
| `403` | 检查发起请求的环境和来源，提示从支持的入口重新打开。 |
| `404` | 对具体接口表示功能、材料、当前版本或访问资格不可用。刷新目录或退回当前可访问入口。 |
| `409` | 结合接口检查当前状态。起始设置未完成时引导补齐，课次或题目已有变化时重新读取，保留服务端提供的状态说明。注册用户名冲突时提示修改用户名。 |
| `413` / `415` | 修正请求体大小或媒体类型。 |
| `416` | 仅用于音频范围不满足。重新加载录音地址或按服务器返回的长度重试。 |
| `429` | 请求频率、不同录音数量、起步课上限或正式课程的共享新学额度已达到。按 `Retry-After` 等待。`HEAD` 只返回响应头。 |
| `500` / `503` | 显示可重试的服务故障提示。确认写操作是否已保存以后再重试。 |

有关学习阶段和原网页控件的细节见[核心交互](../interaction.md)、[界面线框](../ui.md)和[日文输入与音频实测](../mobile-verification.md)。
