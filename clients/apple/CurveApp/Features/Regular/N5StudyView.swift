import SwiftUI

struct N5StudyView: View {
    @Environment(AppState.self) private var appState
    let readingEnabled: Bool
    let onExit: () -> Void

    @State private var state: N5State?
    @State private var busy: Bool = false
    @State private var failureMessage: String = ""
    @State private var retryPayload: [String: Any]?
    @State private var retryCooldown: Int = 0
    @State private var cooldownTask: Task<Void, Never>?
    @State private var shownAt: Date = Date()
    @State private var selectedChoiceId: String? = nil
    @State private var reportInput: ContentIssueInput? = nil

    private var session: N5State.Session? { state?.session }
    private var step: N5Step? { session?.step }
    private var revealed: Bool { step?.feedback?.answer != nil }
    private var canContinue: Bool { step?.kind == "learn" || step?.feedback?.correct == true || revealed }
    private var isBlocked: Bool { busy || retryPayload != nil || retryCooldown > 0 }

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(
                exitTitle: "返回今日",
                title: "N5 日课",
                trailingText: session.map { "\($0.completed) / \($0.total) 步 · 约 \(Int(ceil(Double($0.estimatedSeconds) / 60.0))) 分钟" },
                disabled: busy,
                onExit: onExit
            )

            CurvePageContainer {
                if state == nil && failureMessage.isEmpty {
                    CurvePanel {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("正在加载日课…").foregroundStyle(CurveTheme.muted)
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
                            Button(retryCooldown > 0 ? "请等待 \(retryCooldown) 秒…" : "重试") {
                                submit(retry)
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                            .disabled(busy || retryCooldown > 0)
                        }
                        Button("重新加载") {
                            Task {
                                reportInput = nil
                                selectedChoiceId = nil
                                state = nil
                                await load()
                            }
                        }
                        .buttonStyle(CurveSecondaryButtonStyle())
                        .disabled(busy || retryCooldown > 0)
                    }
                }

                if state?.phase == "locked" {
                    CurvePanel {
                        Text("完成核心起步课后开放")
                            .font(.system(size: 19, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)
                        Button("进入起步期") {
                            appState.openStudy(.starterLesson)
                        }
                        .buttonStyle(CurveSecondaryButtonStyle())
                    }
                }

                if let session, let step {
                    activeStepView(session: session, step: step)
                }

                if let state, state.phase == "ready" || state.phase == "done" {
                    CurvePanel {
                        Text(state.phase == "ready" ? "今天的学习计划" : "今天的日课已结束")
                            .font(.system(size: 20, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)
                        if let budget = state.budgetMinutes {
                            Button("每日学习时间 \(budget) 分钟") {
                                onExit()
                                appState.selectedTab = .settings
                            }
                            .buttonStyle(.plain)
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.accent)
                            .underline()
                        }
                        if state.remainingNewItems == 0 {
                            Text("今日新学额度已用完，可以继续做已安排的复习。")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }
                        if let progress = state.progress {
                            HStack(spacing: 10) {
                                CurveMetricTile(title: "已学知识点", value: "\(progress.covered) / \(progress.total)")
                                CurveMetricTile(title: "当前已掌握", value: "\(progress.mastered) / \(progress.total)")
                            }
                            if progress.total > 0 && progress.covered == progress.total {
                                Text("日课目录已学完，可以继续复习和练习听读。")
                                    .font(.system(size: 14))
                                    .foregroundStyle(CurveTheme.muted)
                            }
                        }
                        if state.katakanaPending == true {
                            Button("完成片假名入门后会开放外来词练习 →") {
                                appState.openStudy(.katakanaHome)
                            }
                            .buttonStyle(CurveMinimalButtonStyle())
                        }
                        if state.phase == "ready" {
                            Button(busy ? "请稍等…" : "开始日课") {
                                submit(["action": "start"])
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                            .disabled(isBlocked)
                        }
                        if state.phase == "done" {
                            OutsideInputReminderView {
                                appState.exitStudy()
                                appState.selectedTab = .media
                            }
                        }
                    }
                }

                if let state, state.phase != "locked" && state.phase != "active" {
                    CurvePanel {
                        Button("今日复习") {
                            appState.openStudy(.courseStudy(.review))
                        }
                        .buttonStyle(CurveSecondaryButtonStyle())

                        Button("固定听读与回放") {
                            appState.openStudy(.fixedListening)
                        }
                        .buttonStyle(CurveSecondaryButtonStyle())

                        if readingEnabled {
                            Button("常规期阅读") {
                                appState.openStudy(.regularReading)
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        }
                    }
                }

                if state?.phase != "active", let resources = state?.resources, !resources.isEmpty {
                    N5ResourcesSection(resources: resources)
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .task {
            await load()
        }
        .onChange(of: step?.id) { _, _ in
            shownAt = Date()
            selectedChoiceId = nil
            reportInput = nil
        }
        .onDisappear {
            cooldownTask?.cancel()
            appState.audio.stop()
        }
    }

    private func activeStepView(session: N5State.Session, step: N5Step) -> some View {
        let kindLabel: String = {
            switch step.kind {
            case "learn": return "新学"
            case "review": return "复习"
            default: return "新学练习"
            }
        }()

        return CurvePanel {
            Text(kindLabel)
                .font(.system(size: 13))
                .foregroundStyle(CurveTheme.muted)
            Text(step.title)
                .font(CurveTheme.japaneseFont(size: 24, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            if let reading = step.reading, reading != step.title {
                Text(reading)
                    .font(CurveTheme.japaneseFont(size: 17))
                    .foregroundStyle(CurveTheme.accent)
            }
            if let meaning = step.meaning {
                Text(meaning)
                    .font(.system(size: 16))
                    .foregroundStyle(CurveTheme.ink)
            }
            if let audio = step.audio {
                CurveAudioControls(url: audio, label: "播放读音")
            }
            if let explanation = step.explanation {
                Text(explanation)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.ink)
                    .lineSpacing(4)
            }
            if let examples = step.examples, !examples.isEmpty {
                Divider().overlay(CurveTheme.line)
                ForEach(Array(examples.enumerated()), id: \.offset) { _, ex in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(ex.text).font(CurveTheme.japaneseFont(size: 19)).foregroundStyle(CurveTheme.ink)
                        if ex.reading != ex.text {
                            Text(ex.reading).font(CurveTheme.japaneseFont(size: 14)).foregroundStyle(CurveTheme.muted)
                        }
                        if !ex.translation.isEmpty {
                            Text(ex.translation).font(.system(size: 14)).foregroundStyle(CurveTheme.muted)
                        }
                        if let exAudio = ex.audio {
                            CurveAudioControls(url: exAudio, label: "播放例句")
                        }
                    }
                    .padding(.vertical, 3)
                }
            }

            if let q = step.question, !canContinue {
                Divider().overlay(CurveTheme.line)
                if let qAudio = q.audio {
                    CurveAudioControls(url: qAudio, label: "播放录音")
                }
                if let hint = q.hint {
                    Text(hint)
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                }
                if q.kind == "input" {
                    CurveAnswerForm(
                        instruction: q.prompt,
                        busy: isBlocked,
                        allowClear: true,
                        resetKey: q.id,
                        onDraft: { draft in
                            let clipped = String(draft.prefix(ContentIssueInput.maxLength))
                            var next = reportInput ?? ContentIssueInput()
                            next.draft = clipped.isEmpty ? nil : clipped
                            reportInput = next.hasContent ? next : nil
                        },
                        onAnswer: { ans in
                            submitAnswer(sessionId: session.id, questionId: q.id, value: ans ?? "", displayLabel: ans ?? "")
                        }
                    )
                } else {
                    Text(q.prompt)
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(CurveTheme.ink)
                    ForEach(q.options ?? []) { opt in
                        let isLast = selectedChoiceId == opt.id
                        Button {
                            selectedChoiceId = opt.id
                            submitAnswer(sessionId: session.id, questionId: q.id, value: opt.id, displayLabel: opt.label)
                        } label: {
                            HStack {
                                Text(opt.label)
                                if isLast {
                                    Spacer()
                                    Text("上次选择")
                                        .font(.system(size: 12))
                                        .foregroundStyle(CurveTheme.accent)
                                }
                            }
                        }
                        .buttonStyle(CurveSecondaryButtonStyle(tinted: isLast))
                        .disabled(isBlocked)
                    }
                    Button("不知道") {
                        selectedChoiceId = nil
                        submitAnswer(sessionId: session.id, questionId: q.id, value: "", displayLabel: "")
                    }
                    .buttonStyle(CurveMinimalButtonStyle())
                    .disabled(isBlocked)
                }
            }

            if let fb = step.feedback {
                VStack(alignment: .leading, spacing: 6) {
                    Text(fb.message)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(fb.correct ? CurveTheme.correct : CurveTheme.incorrect)
                    if let ans = fb.answer {
                        Text("参考答案 · \(ans)")
                            .font(CurveTheme.japaneseFont(size: 17))
                            .foregroundStyle(CurveTheme.ink)
                    }
                }
            }

            if step.feedback?.correct == false && !revealed {
                Button("查看答案") {
                    submit(["action": "reveal", "sessionId": session.id, "stepId": step.id])
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(isBlocked)
            }

            if canContinue {
                Button(step.kind == "learn" ? "开始练习" : "继续") {
                    submit(["action": "next", "sessionId": session.id, "stepId": step.id])
                }
                .buttonStyle(CurvePrimaryButtonStyle())
                .disabled(isBlocked)
            }

            if step.canDeclareMastered == true {
                Button("已完全掌握") {
                    submit(["action": "declare", "sessionId": session.id, "stepId": step.id])
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(isBlocked)
            }

            Divider().overlay(CurveTheme.line)

            ReportContentIssueView(
                location: .formal(scope: "N5", sessionId: session.id, stepId: step.id),
                busy: busy,
                input: reportInput
            )
        }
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

    private func load() async {
        busy = true
        failureMessage = ""
        retryPayload = nil
        defer { busy = false }
        do {
            state = try await appState.api.get("/n5-study")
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

    private func submitAnswer(sessionId: String, questionId: String, value: String, displayLabel: String) {
        let elapsed = max(0, min(86_400_000, Int(Date().timeIntervalSince(shownAt) * 1000)))
        submit([
            "action": "answer",
            "sessionId": sessionId,
            "questionId": questionId,
            "attemptId": UUID().uuidString.lowercased(),
            "answer": value,
            "elapsedMs": elapsed,
        ], submittedDisplay: displayLabel)
    }

    private func submit(_ body: [String: Any], submittedDisplay: String? = nil) {
        guard !busy, retryCooldown == 0 else { return }
        busy = true
        failureMessage = ""
        retryPayload = nil
        appState.audio.stop()
        Task {
            defer { busy = false }
            do {
                let updated: N5State = try await appState.api.post("/n5-study", body: body)
                state = updated
                if body["action"] as? String == "answer" {
                    let rawAnswer = body["answer"] as? String ?? ""
                    let label = submittedDisplay
                        ?? updated.session?.step.question?.options?.first(where: { $0.id == rawAnswer })?.label
                        ?? rawAnswer
                    var next = reportInput ?? ContentIssueInput()
                    next.submitted = String(label.prefix(ContentIssueInput.maxLength))
                    reportInput = next
                    shownAt = Date()
                }
            } catch {
                appState.handlePossibleAuthError(error)
                failureMessage = error.localizedDescription
                retryPayload = body
                if let apiErr = error as? CurveAPIError, let wait = apiErr.retryAfterSeconds {
                    startCooldown(seconds: wait)
                }
            }
        }
    }
}

private struct N5ResourcesSection: View {
    let resources: [N5State.Resource]
    @State private var expanded: Bool = false

    var body: some View {
        CurvePanel {
            DisclosureGroup("N5 参考资料", isExpanded: $expanded) {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(resources) { res in
                        DisclosureGroup(res.title) {
                            VStack(alignment: .leading, spacing: 8) {
                                if !res.body.isEmpty {
                                    Text(res.body).font(.system(size: 14)).foregroundStyle(CurveTheme.ink)
                                }
                                ForEach(Array((res.examples ?? []).enumerated()), id: \.offset) { _, ex in
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(ex.text).font(CurveTheme.japaneseFont(size: 16))
                                        if ex.reading != ex.text {
                                            Text(ex.reading).font(CurveTheme.japaneseFont(size: 13)).foregroundStyle(CurveTheme.muted)
                                        }
                                        Text(ex.translation).font(.system(size: 13)).foregroundStyle(CurveTheme.muted)
                                        if let audio = ex.audio {
                                            CurveAudioControls(url: audio, label: "播放例句")
                                        }
                                    }
                                }
                                ForEach(Array((res.checks ?? []).enumerated()), id: \.offset) { _, chk in
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(chk.prompt).font(.system(size: 14, weight: .medium))
                                        DisclosureGroup("核对参考答案") {
                                            Text(chk.accepted.joined(separator: "／"))
                                                .font(CurveTheme.japaneseFont(size: 14))
                                                .foregroundStyle(CurveTheme.accent)
                                        }
                                    }
                                }
                            }
                            .padding(.top, 6)
                        }
                    }
                }
                .padding(.top, 8)
            }
            .tint(CurveTheme.accent)
        }
    }
}
