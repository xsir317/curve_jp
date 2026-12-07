# Curve 原生客户端待整改问题

2026-12-04 代码审查发现原生客户端更新 `4bcff19` 有以下问题，由客户端团队整改并在原生界面复验。Android Debug 构建、5 项单元测试和 1 项本机服务联调测试通过。Apple 端待在 Xcode 构建和验证。 [客户端接入与交互](client-guide.md) · [外观约定](client-appearance.md)

## 学习起点的首次确认

- **Android 旧账号。** 账号已有学习资料但从未提交 `startingLevel` 时，只修改分钟数、学习目的或兴趣也会被要求选择起点。复验时用这类账号修改分钟数，确认客户端可以省略 `startingLevel` 保存，账号仍可在以后主动确认起点。 [Android 学习设置](../../clients/android/app/src/main/java/com/curvejp/app/ui/AuthScreens.kt)
- **Apple 新账号。** 首次填写学习安排时预选了「从假名入门」，直接保存就会首次写入 `beginner`。复验时用新账号打开学习安排，确认起点初始未选中，学员主动选择后才能保存。两个平台都应复验再次编辑其他设置时，已确认的起点保持原值。 [Apple 学习设置](../../clients/apple/CurveApp/Features/Auth/ProfileFormView.swift) · [学习起点约定](client-guide.md#学习入口与状态)

## 报错时预览并附带本题输入

- **Apple、Android 待接入。** 报错表单展示本题实际将发送的文本，按接口 `input.submitted` 和 `input.draft` 发送。用未提交的草稿、错答后编辑、答对结果和选择题分别联调，核对预览与报文一致。换题后清理旧输入。仅在学员主动提交报错时发送预览中的内容。 [报错协议](client-guide.md#内容报错) · [表单外观](client-appearance.md#手机布局)

## N3 和 N4 错答后保留原作答

Apple 和 Android 收到判分响应后都会重置键入框。学员看到「再试一次」时，刚提交的原文已经清空。用 `/api/v1/n4-study` 和启用开发预览时的 `/api/v1/n3-study` 各做一道键入题，先提交一个可辨认的错答。确认原题、错答及服务端反馈仍在同一题面，学员可以重答或查看参考答案。选择题也应保留上次所选项供对照。进入下一题后再清除上题输入。 [Apple 课程页](../../clients/apple/CurveApp/Features/Regular/CourseStudyView.swift) · [Android 课程页](../../clients/android/app/src/main/java/com/curvejp/app/ui/CourseStudyScreen.kt) · [作答与反馈约定](client-guide.md#作答播放和反馈)

## N3 和 N4 请求按 Retry-After 等待

两个平台的课程页在收到 `429` 时显示等待提示，但「重试提交」仍可立即发送同类请求。联调时让课程提交接口返回带 `Retry-After` 的 `429`。确认等待期间保留当前题目、输入和播放上下文，并暂停同类请求。等待结束后，先核对课次再恢复写入。同一次作答需要网络重试时，保留原 `attemptId`、答案和耗时。 [访问频率约定](client-guide.md#访问频率与每日学习上限) · [错误呈现](client-guide.md#错误呈现)
