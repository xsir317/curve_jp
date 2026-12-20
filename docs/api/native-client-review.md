# Curve 原生客户端待整改问题

2026-12-04 代码审查发现原生客户端更新 `4bcff19` 有以下问题，由客户端团队整改并在原生界面复验。Android Debug 构建、5 项单元测试和 1 项本机服务联调测试通过。Apple 端待在 Xcode 构建和验证。 [客户端接入与交互](client-guide.md) · [外观约定](client-appearance.md)

## 2026-12-20 正式课复习完成提示

服务端沿用原有步骤和推进动作。原生端可按[接入约定](client-guide.md#正式课程到期复习和预算)适配可选完成标志。验收时核对中途跨设备续做、完成后刷新、主动加练及旧响应缺省字段。新学巩固按原题型呈现，无需客户端计时或重排。原生实机待验。

## 2026-12-11 原生 UI 同步

**Android 与 Apple 均待同步并验收。** 以 2026-12-11 的 Web 规范和已实现交互为基准，用各平台组件实现同样的操作顺序、反馈和防误触行为。学习状态、操作可用性和判分仍以 v1 响应为准。下表是本轮同步的验收清单。 [Web 完成记录](../kanban-archive.md#web-ui-与交互升级2026-12-11) · [原生外观约定](client-appearance.md) · [交互约定](client-guide.md#作答播放和反馈)

| 范围 | 两端验收项 |
| --- | --- |
| 基础元件与设置 | 验证链接、主次按钮、禁用、键盘焦点和折叠状态清晰可辨。设置用单列选择学习起点，提供 10、15、20、30 分钟快捷档位和自定义输入，保存后有反馈。外观默认跟随系统，可手动切换浅色、深色，切换立即生效且重启后保留。 [基础元件](../ui.md#16-基础元件与状态-已定) · [原生外观](client-appearance.md#颜色与字体) |
| 教学卡与练习 | 验证 N5–N1 的词卡、汉字卡、题干和例句遵循五级内容层级。长题面、字体放大和软键盘弹出时，教学卡主操作仍位于内容末尾，练习操作区贴底，题干和小假名输入帮助仍可查看。 [正式课布局](client-appearance.md#正式课教学与练习) |
| 作答、掌握与报错 | 验证起步复习、正式课练习及跨级复习提交后保留题干和本人作答，选择题保留所选项。换题后清空上题内容。验证卡片外的掌握设置须确认才提交，取消后回到原步骤，报错能预览附带内容并在提交后保留学习位置。 [作答约定](client-guide.md#作答播放和反馈) · [报错专项](#报错时预览并附带本题输入) |
| 音频与桌面键盘 | 在起步课、正式课、N5 例句和固定听力验证正常播放、慢速、暂停、重听及播放状态。macOS 验证新键入题自动聚焦答题框、`Enter` 提交和推进、`1`–`4` 选项、`R` 重播及提示。键入、输入法组字和可交互控件获得焦点时，检查快捷键与平台行为的优先顺序。移动端以触控为主，隐藏桌面键位提示。 [音频与快捷键](client-guide.md#作答播放和反馈) |
| 今日、进度与影视推荐 | 用正式课账号验证每日学习时间、今日复习主操作和紧凑的补学列表。进度面板按所选级别呈现，单位集中说明，仅剩五十音图时归入「工具与速查」。影视推荐保留主导航和设置入口，题材多选默认折叠，已选项有数量提示，手机首屏可看到作品清单。 [今日](../ui.md#31-今日) · [进度](../ui.md#317-进度) · [影视推荐](../ui.md#321-影视推荐页-已定) |

在 Android 和 Apple 实机上记录验收结果。Apple 端同时覆盖 iOS、iPadOS 的触控布局及 macOS 键盘操作。使用同一测试账号验证退出和重新进入后仍能续做当前课次。

## 2026-12-09 原生开发分支合入

`feat/native-clients` 的 `c73a6a7` 在 `master` 上重放为 `4b416f1`，提交差异一致。Android Debug APK、6 项单元测试和 1 项隔离服务 HTTP 联调通过。Apple 核对了工程的新增源码和资源引用，以及两端随包影视清单的一致性，待在 Xcode 完成构建、测试和原生联调。

## 分组教学、复习与起步课参考答案

**Android、Apple 待接入并实机复验。** 新课和复习的步序由服务端保存，客户端按每次返回的当前步骤推进。需要支持连续教学卡、连续题目、回顾后混排做题，以及直接进入题目的独立抽查。 [分组排题](../architecture.md#42-小组教学与混排考查)

| 入口 | 原生客户端动作 |
| --- | --- |
| `/api/v1/study`、`/api/v1/katakana` | `lesson.question.kind: learn` 且 `reviewPreview: true` 时显示「复习回顾」。提交 `{"action":"answer","questionId":"<当前 ID>"}` 确认卡片，从响应 `state.lesson.question` 继续，`feedback` 为 `null`。 |
| `/api/v1/n5-study`、`/api/v1/n4-study` 至 `/api/v1/n1-study`、`/api/v1/formal-review` | 现有 `learn` 或 `card` 步骤带 `reviewPreview: true` 时显示回顾内容和服务端返回的录音。若有 `startsPractice: true`，推进按钮显示「开始练习」，否则按返回的课次位置显示「继续」或「完成」。推进仍提交 `next`、`sessionId` 和 `stepId`。仅在 `canDeclareMastered: true` 时显示掌握声明。 |
| `/api/v1/starter-review` | 开始时发送 `{"action":"start","grouped":true}`，可保留 `focus`。若有 `state.session.preview`，先展示 `cards` 的字形、读音、词义和可选音频，确认按钮提交 `continue-preview` 和 `previewId: preview.id`。确认后从响应 `state.session.question` 开始计时和作答。恢复会话时同样优先展示 GET 返回的 `session.preview`。 |
| `/api/v1/starter` | 句型替换保留原句或句型提示，并在同题答错时保留输入。次要操作「不知道，查看答案」提交 `reveal`、`lessonId` 和当前 `version`。收到 `substitution-result` 且 `revealed: true` 后显示参考答案和「完成本课」，用响应中的最新版本提交 `advance`。 |

联调检查：

- 用新会话验证 N3 第 1 课先呈现五张词卡，再出现两道词汇填空。假名、N5 和跨级复习各走一轮「回顾 → 开始练习 → 混排考查」。在旧会话、少于三项的短组和独立抽查上分别核对实际返回的步骤。
- 起步复习在回顾页退出并用另一台设备续做。再次确认同一个 `previewId` 应回到当前组的考题。若收到 `409`，GET 当前状态恢复。录音使用响应里的相对 URL 和同一个登录会话，覆盖回顾时播放与切换到考题后播放。
- 第 4 课的替换题验证正常答对、错答后编辑和查看答案三条路径。刷新后按 `revealed` 区分参考答案页和正确反馈。回顾后答对与独立掌握的记录由服务端处理，进度使用服务端返回值。 [接入流程](client-guide.md#分组教学和复习) · [外观约定](client-appearance.md#手机布局) · [OpenAPI](openapi.yaml)

## 学习起点的首次确认

- **Android 旧账号。** 账号已有学习资料但从未提交 `startingLevel` 时，只修改分钟数、学习目的或兴趣也会被要求选择起点。复验时用这类账号修改分钟数，确认客户端可以省略 `startingLevel` 保存，账号仍可在以后主动确认起点。 [Android 学习设置](../../clients/android/app/src/main/java/com/curvejp/app/ui/AuthScreens.kt)
- **Apple 新账号。** 首次填写学习安排时预选了「从假名入门」，直接保存就会首次写入 `beginner`。复验时用新账号打开学习安排，确认起点初始未选中，学员主动选择后才能保存。两个平台都应复验再次编辑其他设置时，已确认的起点保持原值。 [Apple 学习设置](../../clients/apple/CurveApp/Features/Auth/ProfileFormView.swift) · [学习起点约定](client-guide.md#学习入口与状态)

## 报错时预览并附带本题输入

- **Apple、Android 待接入。** 报错表单展示本题实际将发送的文本，按接口 `input.submitted` 和 `input.draft` 发送。用未提交的草稿、错答后编辑、答对结果和选择题分别联调，核对预览与报文一致。换题后清理旧输入。仅在学员主动提交报错时发送预览中的内容。 [报错协议](client-guide.md#内容报错) · [表单外观](client-appearance.md#手机布局)

## N3 和 N4 错答后保留原作答

Apple 和 Android 收到判分响应后都会重置键入框。学员看到「再试一次」时，刚提交的原文已经清空。用 `/api/v1/n4-study` 和启用开发预览时的 `/api/v1/n3-study` 各做一道键入题，先提交一个可辨认的错答。确认原题、错答及服务端反馈仍在同一题面，学员可以重答或查看参考答案。选择题也应保留上次所选项供对照。进入下一题后再清除上题输入。 [Apple 课程页](../../clients/apple/CurveApp/Features/Regular/CourseStudyView.swift) · [Android 课程页](../../clients/android/app/src/main/java/com/curvejp/app/ui/CourseStudyScreen.kt) · [作答与反馈约定](client-guide.md#作答播放和反馈)

## N3 和 N4 请求按 Retry-After 等待

两个平台的课程页在收到 `429` 时显示等待提示，但「重试提交」仍可立即发送同类请求。联调时让课程提交接口返回带 `Retry-After` 的 `429`。确认等待期间保留当前题目、输入和播放上下文，并暂停同类请求。等待结束后，先核对课次再恢复写入。同一次作答需要网络重试时，保留原 `attemptId`、答案和耗时。 [访问频率约定](client-guide.md#访问频率与每日学习上限) · [错误呈现](client-guide.md#错误呈现)
