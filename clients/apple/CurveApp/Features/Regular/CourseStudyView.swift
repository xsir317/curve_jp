import SwiftUI

struct CourseStudyView: View {
    @Environment(AppState.self) private var appState
    let level: CourseLevel
    let onExit: () -> Void

    @State private var state: CourseStudyState?
    @State private var busy: Bool = false
    @State private var failureMessage: String = ""
    @State private var retryPayload: [String: Any]?
    @State private var shownAt: Date = Date()
    @State private var answerCounter: Int = 0

    private var session: CourseStudyState.Session? { state?.session }
    private var step: CourseStudyStep? { session?.step }
    private var feedback: CourseStudyFeedback? { step?.kind == "question" ? step?.feedback : nil }
    private var canContinue: Bool {
        guard let step else { return false }
        if step.kind == "card" { return true }
        return feedback?.correct == true || feedback?.accepted != nil
    }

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
                        if let retry = retryPayload {
                            Button("重试提交") {
                                submit(retry)
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                            .disabled(busy)
                        }
                        Button("重新加载") {
                            Task { await load() }
                        }
                        .buttonStyle(CurveSecondaryButtonStyle())
                        .disabled(busy)
                    }
                }

                if state?.phase == "locked" {
                    CurvePanel {
                        Text(level.isTextOnly ? "N3 课程暂未开放" : "完成 N5 正式日课后开放 N4")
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
                        Text("到期复习")
                            .font(.system(size: 19, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)
                        if state.due > 0 {
                            Button(busy ? "请稍等…" : "开始复习 · \(state.due) 项") {
                                submit(["action": "review"])
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                            .disabled(busy || retryPayload != nil)
                        } else {
                            Text("当前没有到期的复习。")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }
                    }

                    // Course module directory
                    CourseModuleCatalog(
                        state: state,
                        disabled: busy || retryPayload != nil
                    ) { lessonId in
                        submit(["action": "start", "lessonId": lessonId])
                    }
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .task {
            await load()
        }
        .onChange(of: step?.id) { _, _ in
            shownAt = Date()
        }
        .onDisappear {
            appState.audio.stop()
        }
    }

    private func activeSessionCard(session: CourseStudyState.Session, step: CourseStudyStep) -> some View {
        CurvePanel {
            Text(session.title)
                .font(.system(size: 13))
                .foregroundStyle(CurveTheme.muted)

            if step.kind == "card", let card = step.card {
                Text(card.title)
                    .font(card.kind == "vocabulary" ? CurveTheme.japaneseFont(size: 24, weight: .semibold) : .system(size: 22, weight: .bold))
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
                    disabled: busy || retryPayload != nil,
                    resetKey: "\(step.id)-\(answerCounter)"
                ) { ans in
                    submitAnswer(sessionId: session.id, stepId: step.id, value: ans ?? "")
                }
            }

            if let fb = feedback, !fb.correct, fb.accepted == nil {
                Button("查看参考答案") {
                    submit(["action": "reveal", "sessionId": session.id, "stepId": step.id])
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(busy || retryPayload != nil)
            }

            if canContinue {
                let nextLabel: String = {
                    if step.kind == "card" { return "开始练习" }
                    return session.cursor + 1 == session.total ? "完成" : "继续"
                }()
                Button(busy ? "请稍等…" : nextLabel) {
                    submit(["action": "next", "sessionId": session.id, "stepId": step.id])
                }
                .buttonStyle(CurvePrimaryButtonStyle())
                .disabled(busy || retryPayload != nil)
            }
        }
        .id(step.id)
    }

    private func cardCategoryBadge(_ card: CourseCard) -> String {
        let base: String = {
            switch card.kind {
            case "vocabulary": return "词汇"
            case "grammar": return "语法"
            case "contrast": return "辨析"
            case "scene": return level.isTextOnly ? "场景阅读" : "场景听读"
            default: return card.kind
            }
        }()
        if card.importance == "high" { return "\(base) · 重点" }
        if card.importance == "low" { return "\(base) · 低优先" }
        return base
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
        guard !busy else { return }
        busy = true
        failureMessage = ""
        retryPayload = nil
        appState.audio.stop()
        Task {
            defer { busy = false }
            do {
                let updated: CourseStudyState = try await appState.api.post(level.endpoint, body: body)
                state = updated
                if body["action"] as? String == "answer" {
                    answerCounter += 1
                    shownAt = Date()
                }
            } catch {
                appState.handlePossibleAuthError(error)
                failureMessage = error.localizedDescription
                retryPayload = body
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
    let resetKey: String
    let onAnswer: (String?) -> Void

    @State private var clipsExpanded: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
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
                    Button(opt) {
                        onAnswer(opt)
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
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

                CurveAnswerForm(
                    instruction: question.kind == "reading" ? "键入读音（假名或罗马字）" : "键入答案",
                    busy: disabled,
                    showInputGuide: question.kind == "reading",
                    resetKey: resetKey,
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
    let disabled: Bool
    let onStart: (String) -> Void

    private var totalLessons: Int {
        state.modules.reduce(0) { $0 + $1.lessons.count }
    }

    private var completedLessons: Int {
        state.modules.reduce(0) { sum, m in sum + m.lessons.filter { $0.status == "done" }.count }
    }

    private var canStartNew: Bool {
        guard let quota = state.newStudy else { return true }
        return quota.nextLessonSize <= quota.remaining
    }

    var body: some View {
        CurvePanel {
            Text("课程目录")
                .font(.system(size: 19, weight: .bold))
                .foregroundStyle(CurveTheme.ink)
            Text("已完成 \(completedLessons) / \(totalLessons) 课")
                .font(.system(size: 14))
                .foregroundStyle(CurveTheme.muted)

            if let quota = state.newStudy, !canStartNew {
                Text("今日还能安排 \(quota.remaining) 项新学，这课需要 \(quota.nextLessonSize) 项，明天可以继续。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            ForEach(state.modules) { module in
                CourseModuleDisclosure(
                    module: module,
                    disabled: disabled || !canStartNew,
                    onStart: onStart
                )
            }
        }
    }
}

private struct CourseModuleDisclosure: View {
    let module: CourseStudyState.Module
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
                        Button("开始「\(lesson.title)」") {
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
