import SwiftUI

struct CourseStudyView: View {
    @Environment(AppState.self) private var appState
    let level: CourseLevel
    let onExit: () -> Void

    @State private var state: CourseStudyState?
    @State private var busy: Bool = false
    @State private var failureMessage: String = ""
    @State private var retryPayload: [String: Any]?
    @State private var retryCooldown: Int = 0
    @State private var cooldownTask: Task<Void, Never>?
    @State private var shownAt: Date = Date()
    @State private var reviewCompleted: Bool = false

    // Preserved answer & content-issue preview state (cleared only when step.id changes or reload)
    @State private var selectedChoice: String? = nil
    @State private var reportInput: ContentIssueInput? = nil

    private var session: CourseStudyState.Session? { state?.session }
    private var step: CourseStudyStep? { session?.step }
    private var feedback: CourseStudyFeedback? { step?.kind == "question" ? step?.feedback : nil }
    private var canContinue: Bool {
        guard let step else { return false }
        if step.kind == "card" { return true }
        return feedback?.correct == true || feedback?.accepted != nil
    }
    private var isBlocked: Bool { busy || retryPayload != nil || retryCooldown > 0 }

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(
                exitTitle: "返回今日",
                title: level.title,
                trailingText: session.map { "第 \($0.cursor + 1) / \($0.total) 步" },
                disabled: busy,
                onExit: onExit
            )

            CurvePageContainer {
                if state == nil && failureMessage.isEmpty {
                    CurvePanel {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("正在加载课程…").foregroundStyle(CurveTheme.muted)
                        }
                    }
                }

                if !failureMessage.isEmpty {
                    CurvePanel {
                        Text(failureMessage)
                            .font(.system(size: 15))
                            .foregroundStyle(CurveTheme.incorrect)
                        if retryCooldown > 0 {
                            Text("请求频率已达上限，请等待 \(retryCooldown) 秒后再试。")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }
                        if let retry = retryPayload {
                            Button(retryCooldown > 0 ? "请等待 \(retryCooldown) 秒…" : "重试提交") {
                                submit(retry)
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                            .disabled(busy || retryCooldown > 0)
                        }
                        Button("重新加载") {
                            Task { await reloadState() }
                        }
                        .buttonStyle(CurveSecondaryButtonStyle())
                        .disabled(busy || retryCooldown > 0)
                    }
                }

                if state?.phase == "locked" {
                    CurvePanel {
                        let lockedTitle: String = {
                            if level.isMixed { return "正式课程复习暂未开放" }
                            if level.isTextOnly { return "\(level.rawValue) 课程暂未开放" }
                            return "完成 N5 正式日课后开放 N4"
                        }()
                        Text(lockedTitle)
                            .font(.system(size: 19, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)
                        Button("返回今日", action: onExit)
                            .buttonStyle(CurveSecondaryButtonStyle())
                    }
                }

                if let session, let step {
                    activeSessionCard(session: session, step: step)
                }

                if let state, session == nil, state.phase != "locked" {
                    // Due review card
                    CurvePanel {
                        Text(reviewCompleted ? "本轮复习完成" : "到期复习")
                            .font(.system(size: 19, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)

                        if level.isMixed {
                            if state.due > 0 {
                                Button(busy ? "请稍等…" : "开始复习 · \(state.due) 项") {
                                    submit(["action": "review"])
                                }
                                .buttonStyle(CurvePrimaryButtonStyle())
                                .disabled(isBlocked)

                                if let outstanding = state.outstandingDue, outstanding > state.due {
                                    Text("另有 \(outstanding - state.due) 项到期，将在后续每日计划中继续安排。")
                                        .font(.system(size: 14))
                                        .foregroundStyle(CurveTheme.muted)
                                }
                            } else {
                                Text(
                                    (state.outstandingDue ?? 0) > 0
                                        ? "还有 \(state.outstandingDue ?? 0) 项到期，将在后续每日计划中继续安排。"
                                        : "当前没有待安排的到期复习。"
                                )
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                            }

                            if state.extraReviewAvailable == true {
                                Button(busy ? "请稍等…" : "再练一组") {
                                    submit(["action": "extra-review"])
                                }
                                .buttonStyle(CurveSecondaryButtonStyle())
                                .disabled(isBlocked)
                            }

                            if let low = state.lowImportanceDue, low > 0 {
                                Text("含 \(low) 项低优先内容。")
                                    .font(.system(size: 13))
                                    .foregroundStyle(CurveTheme.muted)
                            }

                            if reviewCompleted {
                                OutsideInputReminderView {
                                    appState.exitStudy()
                                    appState.selectedTab = .media
                                }
                            }
                        } else {
                            Button("查看今日复习") {
                                appState.openStudy(.courseStudy(.review))
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                        }
                    }

                    // Course module directory (for N4–N1)
                    if !level.isMixed {
                        CourseModuleCatalog(
                            state: state,
                            advanced: level.isAdvanced,
                            disabled: isBlocked,
                            onOpenElectiveSettings: {
                                appState.exitStudy()
                                appState.selectedTab = .settings
                            },
                            onStart: { lessonId in
                                submit(["action": "start", "lessonId": lessonId])
                            }
                        )
                    }

                    if level.isTextOnly {
                        Button("课程来源与许可") {
                            appState.openStudy(.about)
                        }
                        .buttonStyle(CurveMinimalButtonStyle())
                    }
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .task(id: level) {
            await load()
        }
        .onChange(of: step?.id) { _, _ in
            shownAt = Date()
            selectedChoice = nil
            reportInput = nil
        }
        .onDisappear {
            cooldownTask?.cancel()
            appState.audio.stop()
        }
    }

    private func activeSessionCard(session: CourseStudyState.Session, step: CourseStudyStep) -> some View {
        CurvePanel {
            let subtitle = (level.isMixed && step.kind == "question") ? (step.question?.level ?? session.title) : session.title
            Text(subtitle)
                .font(.system(size: 13, weight: level.isMixed ? .semibold : .regular))
                .foregroundStyle(level.isMixed ? CurveTheme.accent : CurveTheme.muted)

            if step.kind == "card", let card = step.card {
                let useJapaneseTitle = card.kind == "vocabulary" || card.kind == "kanji"
                Text(card.title)
                    .font(useJapaneseTitle ? CurveTheme.japaneseFont(size: card.kind == "kanji" ? 36 : 24, weight: .semibold) : .system(size: 22, weight: .bold))
                    .foregroundStyle(CurveTheme.ink)
                Text(cardCategoryBadge(card))
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)

                CourseCardBody(card: card, textOnly: level.isTextOnly)
            } else if step.kind == "question", let question = step.question {
                Text(session.mode == "review" ? "到期复习" : "练习")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundStyle(CurveTheme.ink)

                CourseQuestionBody(
                    question: question,
                    feedback: feedback,
                    canContinue: canContinue,
                    disabled: isBlocked,
                    selectedChoice: selectedChoice,
                    resetKey: step.id,
                    onDraft: { draft in
                        updateDraft(draft)
                    },
                    onAnswer: { ans in
                        if question.kind == "choice" {
                            selectedChoice = ans
                        }
                        submitAnswer(sessionId: session.id, stepId: step.id, value: ans ?? "")
                    }
                )
            }

            if let fb = feedback, !fb.correct, fb.accepted == nil {
                Button("查看参考答案") {
                    submit(["action": "reveal", "sessionId": session.id, "stepId": step.id])
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(isBlocked)
            }

            if canContinue {
                let nextLabel = step.advanceLabel(hasNextStep: session.cursor + 1 < session.total)
                Button(busy ? "请稍等…" : nextLabel) {
                    submit(["action": "next", "sessionId": session.id, "stepId": step.id])
                }
                .buttonStyle(CurvePrimaryButtonStyle())
                .disabled(isBlocked)
            }

            if step.kind == "card" && step.canDeclareMastered == true {
                Button("已完全掌握") {
                    submit(["action": "declare", "sessionId": session.id, "stepId": step.id])
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(isBlocked)
            }

            Divider().overlay(CurveTheme.line)

            ReportContentIssueView(
                location: .formal(scope: level.rawValue, sessionId: session.id, stepId: step.id),
                busy: busy,
                input: reportInput
            )
        }
        .id(step.id)
    }

    private func cardCategoryBadge(_ card: CourseCard) -> String {
        let base: String = {
            switch card.kind {
            case "vocabulary": return "词汇"
            case "grammar": return "语法"
            case "contrast": return "辨析"
            case "kanji": return "汉字・读音"
            case "scene": return level.isTextOnly ? "场景阅读" : "场景听读"
            default: return card.kind
            }
        }()
        if card.importance == "high" { return "\(base) · 重点" }
        if card.importance == "low" { return "\(base) · 低优先" }
        return base
    }

    private func updateDraft(_ value: String) {
        let trimmed = String(value.prefix(ContentIssueInput.maxLength))
        var next = reportInput ?? ContentIssueInput()
        next.draft = trimmed.isEmpty ? nil : trimmed
        reportInput = next.hasContent ? next : nil
    }

    private func recordSubmitted(_ value: String) {
        let clipped = String(value.prefix(ContentIssueInput.maxLength))
        var next = reportInput ?? ContentIssueInput()
        next.submitted = clipped
        reportInput = next
    }

    private func startCooldown(seconds: Int) {
        cooldownTask?.cancel()
        retryCooldown = max(1, seconds)
        cooldownTask = Task {
            while !Task.isCancelled && retryCooldown > 0 {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                if Task.isCancelled { break }
                retryCooldown = max(0, retryCooldown - 1)
            }
        }
    }

    private func reloadState() async {
        reportInput = nil
        selectedChoice = nil
        state = nil
        await load()
    }

    private func load() async {
        busy = true
        failureMessage = ""
        retryPayload = nil
        defer { busy = false }
        do {
            state = try await appState.api.get(level.endpoint)
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            failureMessage = error.localizedDescription
            if let apiErr = error as? CurveAPIError, let wait = apiErr.retryAfterSeconds {
                startCooldown(seconds: wait)
            }
        }
    }

    private func submitAnswer(sessionId: String, stepId: String, value: String) {
        let elapsed = max(0, min(86_400_000, Int(Date().timeIntervalSince(shownAt) * 1000)))
        submit([
            "action": "answer",
            "sessionId": sessionId,
            "stepId": stepId,
            "attemptId": UUID().uuidString.lowercased(),
            "answer": value,
            "elapsedMs": elapsed,
        ])
    }

    private func submit(_ body: [String: Any]) {
        guard !busy, retryCooldown == 0 else { return }
        busy = true
        failureMessage = ""
        retryPayload = nil
        appState.audio.stop()
        let priorMode = session?.mode
        Task {
            defer { busy = false }
            do {
                let updated: CourseStudyState = try await appState.api.post(level.endpoint, body: body)
                state = updated
                if updated.session != nil {
                    reviewCompleted = false
                } else if body["action"] as? String == "next" && priorMode == "review" {
                    reviewCompleted = true
                }
                if body["action"] as? String == "answer" {
                    recordSubmitted(body["answer"] as? String ?? "")
                    shownAt = Date()
                }
            } catch {
                appState.handlePossibleAuthError(error)
                failureMessage = error.localizedDescription
                // Preserve exact payload (including attemptId, answer, elapsedMs) for safe retry
                retryPayload = body
                if let apiErr = error as? CurveAPIError, let wait = apiErr.retryAfterSeconds {
                    startCooldown(seconds: wait)
                }
            }
        }
    }
}

private struct CourseCardBody: View {
    let card: CourseCard
    let textOnly: Bool
    @State private var sceneExpanded: Bool = false

    private var isScene: Bool { card.kind == "scene" }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let reading = card.reading, reading != card.title {
                Text(reading)
                    .font(CurveTheme.japaneseFont(size: 17))
                    .foregroundStyle(CurveTheme.accent)
            }

            if !textOnly, let audio = card.audio {
                CurveAudioControls(url: audio, label: "播放读音")
            }

            Text(card.explanation)
                .font(.system(size: 15))
                .foregroundStyle(CurveTheme.ink)
                .lineSpacing(5)

            if let zhTrap = card.zhTrap, !zhTrap.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("中日词义提醒")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(CurveTheme.accent)
                    Text(zhTrap)
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.ink)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 8).fill(CurveTheme.paper))
            }

            let sceneAudios = isScene ? card.examples.compactMap(\.audio) : []
            if !textOnly && !sceneAudios.isEmpty {
                CurveAudioControls(urls: sceneAudios, label: "播放整段")
            }

            if isScene {
                DisclosureGroup("查看原文、假名和译文", isExpanded: $sceneExpanded) {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(Array(card.examples.enumerated()), id: \.offset) { _, ex in
                            VStack(alignment: .leading, spacing: 4) {
                                if let role = ex.role, !role.isEmpty {
                                    Text(role).font(.system(size: 12, weight: .medium)).foregroundStyle(CurveTheme.muted)
                                }
                                exampleContent(ex)
                            }
                        }
                    }
                    .padding(.top, 8)
                }
                .tint(CurveTheme.accent)
                .onAppear {
                    if textOnly { sceneExpanded = true }
                }
            } else if !card.examples.isEmpty {
                Divider().overlay(CurveTheme.line)
                if card.kind == "kanji" {
                    Text("例词")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(CurveTheme.muted)
                }
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(card.examples.enumerated()), id: \.offset) { _, ex in
                        VStack(alignment: .leading, spacing: 6) {
                            exampleContent(ex)
                            if !textOnly, let exAudio = ex.audio {
                                CurveAudioControls(url: exAudio, label: "播放例句")
                            }
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func exampleContent(_ ex: CourseExample) -> some View {
        Text(ex.text)
            .font(CurveTheme.japaneseFont(size: 19))
            .foregroundStyle(CurveTheme.ink)
            .lineSpacing(6)
        if ex.reading != ex.text {
            Text(ex.reading)
                .font(CurveTheme.japaneseFont(size: 14))
                .foregroundStyle(CurveTheme.muted)
        }
        Text(ex.meaning)
            .font(.system(size: 14))
            .foregroundStyle(CurveTheme.muted)
    }
}

private struct CourseQuestionBody: View {
    let question: CourseQuestion
    let feedback: CourseStudyFeedback?
    let canContinue: Bool
    let disabled: Bool
    let selectedChoice: String?
    let resetKey: String
    let onDraft: (String) -> Void
    let onAnswer: (String?) -> Void

    @State private var clipsExpanded: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let hint = question.hint, !hint.isEmpty {
                Text(hint)
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            if let audio = question.audio {
                CurveAudioControls(url: audio, label: "播放录音")
            }

            if let clips = question.audioClips, !clips.isEmpty {
                CurveAudioControls(urls: clips.map(\.audio), label: "重听整段")
                DisclosureGroup("分句重听", isExpanded: $clipsExpanded) {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(clips.enumerated()), id: \.offset) { idx, clip in
                            let roleSuffix = clip.role.map { "（\($0)）" } ?? ""
                            CurveAudioControls(url: clip.audio, label: "播放第 \(idx + 1) 句\(roleSuffix)")
                        }
                    }
                    .padding(.top, 6)
                }
                .tint(CurveTheme.accent)
            }

            if canContinue {
                Text(question.prompt)
                    .font(CurveTheme.japaneseFont(size: 17))
                    .foregroundStyle(CurveTheme.ink)
                    .lineSpacing(6)
            } else if question.kind == "choice" {
                Text(question.prompt)
                    .font(CurveTheme.japaneseFont(size: 17))
                    .foregroundStyle(CurveTheme.ink)
                    .lineSpacing(6)

                ForEach(question.options ?? [], id: \.self) { opt in
                    let isLastSelected = selectedChoice == opt
                    Button {
                        onAnswer(opt)
                    } label: {
                        HStack {
                            Text(opt)
                                .multilineTextAlignment(.leading)
                            if isLastSelected {
                                Spacer()
                                Text("上次选择")
                                    .font(.system(size: 12))
                                    .foregroundStyle(CurveTheme.accent)
                            }
                        }
                    }
                    .buttonStyle(CurveSecondaryButtonStyle(tinted: isLastSelected))
                    .disabled(disabled)
                }
                Button("不知道") {
                    onAnswer(nil)
                }
                .buttonStyle(CurveMinimalButtonStyle())
                .disabled(disabled)
            } else {
                Text(question.prompt)
                    .font(CurveTheme.japaneseFont(size: 17))
                    .foregroundStyle(CurveTheme.ink)
                    .lineSpacing(6)
                    .frame(maxWidth: .infinity, alignment: .leading)

                let instruction: String = {
                    if question.inputFormat == "letter-order" { return "按题面顺序键入片段字母" }
                    return question.kind == "reading" ? "键入读音（假名或罗马字）" : "键入答案"
                }()

                CurveAnswerForm(
                    instruction: instruction,
                    busy: disabled,
                    showInputGuide: question.kind == "reading",
                    inputFormat: question.inputFormat,
                    allowClear: true,
                    resetKey: resetKey,
                    onDraft: onDraft,
                    onAnswer: onAnswer
                )
            }

            if let fb = feedback {
                VStack(alignment: .leading, spacing: 6) {
                    Text(fb.message)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(fb.correct ? CurveTheme.correct : CurveTheme.incorrect)
                    if let accepted = fb.accepted, !accepted.isEmpty {
                        Text("参考答案 · \(accepted.joined(separator: "／"))")
                            .font(CurveTheme.japaneseFont(size: 17))
                            .foregroundStyle(CurveTheme.ink)
                    }
                }
            }
        }
    }
}

private struct CourseModuleCatalog: View {
    let state: CourseStudyState
    let advanced: Bool
    let disabled: Bool
    let onOpenElectiveSettings: () -> Void
    let onStart: (String) -> Void

    private var coreModules: [CourseStudyState.Module] {
        state.modules.filter { $0.elective != true }
    }

    private var totalCoreLessons: Int {
        coreModules.reduce(0) { $0 + $1.lessons.count }
    }

    private var completedCoreLessons: Int {
        coreModules.reduce(0) { sum, m in sum + m.lessons.filter { $0.status == "done" }.count }
    }

    private var hasNewItems: Bool {
        guard let quota = state.newStudy else { return true }
        return quota.nextLessonSize <= quota.remaining
    }

    private var hasTime: Bool {
        state.newStudy?.timeAvailable != false
    }

    private var continuing: Bool {
        state.newStudy?.continuing == true
    }

    var body: some View {
        CurvePanel {
            HStack {
                Text("课程目录")
                    .font(.system(size: 19, weight: .bold))
                    .foregroundStyle(CurveTheme.ink)
                Spacer()
                if advanced {
                    Button("选修词汇设置", action: onOpenElectiveSettings)
                        .buttonStyle(.plain)
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.accent)
                        .underline()
                }
            }
            Text("\(advanced ? "核心课已完成" : "已完成") \(completedCoreLessons) / \(totalCoreLessons) 课")
                .font(.system(size: 14))
                .foregroundStyle(CurveTheme.muted)

            if let quota = state.newStudy, !hasNewItems {
                Text("今日还能安排 \(quota.remaining) 项新学，这课需要 \(quota.nextLessonSize) 项，明天可以继续。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            if !hasTime {
                Text("今天的学习时间已安排，明天可以开始新课。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            ForEach(state.modules) { module in
                CourseModuleDisclosure(
                    module: module,
                    continuing: continuing,
                    disabled: disabled || !hasNewItems || !hasTime,
                    onStart: onStart
                )
            }
        }
    }
}

private struct CourseModuleDisclosure: View {
    let module: CourseStudyState.Module
    let continuing: Bool
    let disabled: Bool
    let onStart: (String) -> Void

    @State private var expanded: Bool = false

    private var doneCount: Int {
        module.lessons.filter { $0.status == "done" }.count
    }

    var body: some View {
        DisclosureGroup(isExpanded: $expanded) {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(module.lessons) { lesson in
                    if lesson.status == "ready" {
                        Button("\(continuing ? "继续" : "开始")「\(lesson.title)」") {
                            onStart(lesson.id)
                        }
                        .buttonStyle(CurvePrimaryButtonStyle())
                        .disabled(disabled)
                    } else {
                        HStack {
                            Text(lesson.title)
                                .font(.system(size: 15))
                                .foregroundStyle(CurveTheme.ink)
                            Spacer()
                            Text(lesson.status == "done" ? "已完成" : "待开放")
                                .font(.system(size: 13))
                                .foregroundStyle(lesson.status == "done" ? CurveTheme.correct : CurveTheme.muted)
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            .padding(.top, 8)
        } label: {
            HStack {
                Text(module.title)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Spacer()
                Text("\(doneCount) / \(module.lessons.count) 课")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
        .tint(CurveTheme.accent)
        .onAppear {
            if module.lessons.contains(where: { $0.status == "ready" }) {
                expanded = true
            }
        }
    }
}
