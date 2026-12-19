import SwiftUI

struct StarterReviewView: View {
    @Environment(AppState.self) private var appState
    let focus: String?
    let onExit: () -> Void

    struct GradedSnapshot {
        var result: StarterReviewResult
        let question: StarterReviewQuestion?
        let submittedAnswer: String?
    }

    @State private var state: StarterReviewState?
    @State private var graded: GradedSnapshot?
    @State private var concepts: StarterConceptState?
    @State private var busy: Bool = false
    @State private var errorMessage: String = ""
    @State private var questionShownAt: Date = Date()

    private var preview: StarterReviewPreview? { state?.session?.preview }
    private var question: StarterReviewQuestion? { preview == nil ? state?.session?.question : nil }
    private var feedback: StarterReviewFeedback? { graded?.result.feedback }
    private var activeListenOptions: [StarterReviewOption] {
        guard feedback == nil, preview == nil, let q = question, q.kind == "listen" else { return [] }
        return q.options ?? []
    }
    private var primaryAudioURL: String? {
        if let q = graded?.question, feedback != nil, q.kind == "listen" { return q.audio }
        if feedback == nil, preview == nil, let q = question, q.kind == "listen" { return q.audio }
        return nil
    }

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(
                exitTitle: "返回",
                title: "起步课复习",
                trailingText: state?.session.flatMap { s in
                    (s.preview != nil || s.question != nil) ? "第 \(s.position) / \(s.total) 题" : nil
                },
                disabled: busy,
                onExit: onExit
            )

            CurvePageContainer {
                if !errorMessage.isEmpty {
                    CurveErrorBanner(message: errorMessage, reloadLabel: "重新加载复习") {
                        Task { await load() }
                    }
                }

                if state == nil && errorMessage.isEmpty {
                    CurvePanel {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("正在加载复习…").foregroundStyle(CurveTheme.muted)
                        }
                    }
                } else if let gradedSnap = graded, let fb = gradedSnap.result.feedback {
                    feedbackSection(snap: gradedSnap, fb: fb)
                } else if let preview {
                    previewSection(preview: preview)
                } else if let q = question {
                    CurvePanel {
                        Text(questionTitle(q.kind))
                            .font(.system(size: 13))
                            .foregroundStyle(CurveTheme.muted)
                        questionContent(q)
                    }
                    .id(q.id)
                } else if let state {
                    CurvePanel {
                        Text(state.session != nil ? "本轮复习完成" : (state.due > 0 ? "待复习 \(state.due) 项" : "暂无待复习内容"))
                            .font(.system(size: 20, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)

                        if state.due > 0 {
                            Button(busy ? "正在准备…" : (state.session != nil ? "继续复习（\(state.due) 项）" : "开始复习")) {
                                submit(["action": "start", "grouped": true])
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                            .disabled(busy)
                        } else if let nextDue = state.nextDue {
                            Text("下次复习 \(CurveDateFormatter.formatReviewTime(nextDue))")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }

                        if state.session != nil {
                            OutsideInputReminderView {
                                appState.exitStudy()
                                appState.selectedTab = .media
                            }
                        }

                        Button("起步概念手册") {
                            appState.openStudy(.starterConcepts(highlightId: nil))
                        }
                        .buttonStyle(CurveSecondaryButtonStyle())

                        Button("返回今日", action: onExit)
                            .buttonStyle(CurveSecondaryButtonStyle())
                    }
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .studyKeyboardShortcuts(
            enabled: !busy,
            canAdvance: feedback != nil || (feedback == nil && preview != nil),
            optionCount: activeListenOptions.count,
            canReplayAudio: primaryAudioURL != nil,
            onAdvance: {
                if feedback != nil {
                    proceedAfterFeedback()
                } else if let preview {
                    submit(["action": "continue-preview", "previewId": preview.id])
                }
            },
            onChoice: { idx in
                if let q = question, idx < activeListenOptions.count {
                    submitAnswer(question: q, value: activeListenOptions[idx].id)
                }
            },
            onReplay: {
                if let audio = primaryAudioURL {
                    appState.audio.playSequence(urls: [audio], rate: 1.0, toggle: true)
                }
            }
        )
        .task {
            await load()
        }
        .onChange(of: question?.id) { _, _ in
            questionShownAt = Date()
        }
        .onDisappear {
            appState.audio.stop()
        }
    }

    private func previewSection(preview: StarterReviewPreview) -> some View {
        CurvePanel {
            Text("复习回顾")
                .font(.system(size: 13))
                .foregroundStyle(CurveTheme.muted)

            VStack(alignment: .leading, spacing: 14) {
                ForEach(Array(preview.cards.enumerated()), id: \.offset) { idx, card in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(card.text)
                            .font(CurveTheme.japaneseFont(size: 22, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        if card.reading != card.text {
                            Text(card.reading)
                                .font(CurveTheme.japaneseFont(size: 15))
                                .foregroundStyle(CurveTheme.muted)
                        }
                        Text(card.meaning)
                            .font(.system(size: 15))
                            .foregroundStyle(CurveTheme.ink)
                        if let audio = card.audio {
                            CurveAudioControls(url: audio, label: "播放读音")
                        }
                    }
                    if idx + 1 < preview.cards.count {
                        Divider().overlay(CurveTheme.line)
                    }
                }
            }

            Button {
                submit(["action": "continue-preview", "previewId": preview.id])
            } label: {
                HStack(spacing: 6) {
                    Text(busy ? "请稍等…" : "开始练习")
                    ShortcutHintBadge(keys: "Enter")
                }
            }
            .buttonStyle(CurvePrimaryButtonStyle())
            .disabled(busy)
        }
        .id(preview.id)
    }

    private func feedbackSection(snap: GradedSnapshot, fb: StarterReviewFeedback) -> some View {
        let q = snap.question
        let readings = [fb.reading] + (fb.alternateReadings ?? [])
        let nasalNote = (fb.correct && q?.kind != "listen")
            ? NasalBoundaryHelper.nasalFeedback(raw: snap.submittedAnswer, readings: readings)
            : ""
        let missedTarget = !fb.correct && (q?.kind == "produce" || q?.kind == "grammar-production")
        let answerDisplay: String? = {
            guard let raw = snap.submittedAnswer else { return nil }
            if q?.kind == "listen" {
                return q?.options?.first(where: { $0.id == raw })?.label ?? raw
            }
            return raw
        }()
        let continueLabel: String = {
            if snap.result.state.session?.preview != nil { return "下一组" }
            if snap.result.state.session?.question != nil { return "下一题" }
            return "完成本轮"
        }()

        return VStack(alignment: .leading, spacing: 12) {
            CurvePanel {
                VStack(alignment: .leading, spacing: 14) {
                    if let q {
                        Text(questionTitle(q.kind))
                            .font(.system(size: 13))
                            .foregroundStyle(CurveTheme.muted)
                        questionSummary(q)
                    }

                    if let ans = answerDisplay {
                        SubmittedAnswerBlock(answer: ans, isJapanese: q != nil && q?.kind != "listen")
                    }

                    Text(!nasalNote.isEmpty ? "注意「ん」的读法" : (fb.correct ? "答对了" : (missedTarget ? "本题目标表达" : "这次没有答对")))
                        .font(.system(size: 20, weight: .bold))
                        .foregroundStyle(!nasalNote.isEmpty ? CurveTheme.ink : (fb.correct ? CurveTheme.correct : (missedTarget ? CurveTheme.ink : CurveTheme.incorrect)))

                    if !nasalNote.isEmpty {
                        Text(nasalNote)
                            .font(.system(size: 15))
                            .foregroundStyle(CurveTheme.ink)
                    }

                    if missedTarget {
                        Text(TargetExpressionCopy.targetMiss)
                            .font(.system(size: 15))
                            .foregroundStyle(CurveTheme.ink)
                    }

                    let isGrammar = fb.kind == "grammar"
                    row(label: isGrammar ? "示例答案" : "写法", value: fb.text, isJapanese: true, large: true)
                    row(label: "读音", value: readings.joined(separator: "／"), isJapanese: true)
                    row(label: isGrammar ? "用法" : "词义", value: fb.meaning)

                    if let nextDue = fb.nextDue {
                        Text("\(fb.declaredUntil != nil ? "下次抽查" : "下次复习") \(CurveDateFormatter.formatReviewTime(nextDue))")
                            .font(.system(size: 13))
                            .foregroundStyle(CurveTheme.muted)
                    }

                    if !fb.correct {
                        let revisitConcepts = concepts?.concepts.filter { $0.suggested == "revisit" } ?? []
                        ForEach(revisitConcepts) { c in
                            Button("建议回看 · \(c.title)") {
                                appState.openStudy(.starterConcepts(highlightId: c.id))
                            }
                            .buttonStyle(CurveSecondaryButtonStyle(tinted: true))
                        }
                    }

                    Button(action: proceedAfterFeedback) {
                        HStack(spacing: 6) {
                            Text(continueLabel)
                            ShortcutHintBadge(keys: "Enter")
                        }
                    }
                    .buttonStyle(CurvePrimaryButtonStyle())
                }
            }

            if let wordId = fb.wordId {
                CurvePanel {
                    WordMasteryControl(wordId: wordId, declaredUntil: fb.declaredUntil) { result in
                        if let next = result.nextDue, let current = graded?.result.feedback {
                            let updatedFb = StarterReviewFeedback(
                                correct: current.correct,
                                text: current.text,
                                reading: current.reading,
                                meaning: current.meaning,
                                nextDue: next,
                                kind: current.kind,
                                wordId: current.wordId,
                                declaredUntil: next,
                                alternateReadings: current.alternateReadings
                            )
                            graded?.result = StarterReviewResult(state: result.state, feedback: updatedFb, nextDue: next)
                        }
                        state = result.state
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func questionSummary(_ q: StarterReviewQuestion) -> some View {
        if q.kind == "listen" {
            if let audio = q.audio {
                CurveAudioControls(url: audio, label: "重听原音", shortcutHint: "R")
            }
        } else {
            let isJapanesePrompt = q.kind == "read" || q.kind == "grammar-connection"
            VStack(alignment: .leading, spacing: 6) {
                if let prompt = q.prompt {
                    Text(prompt)
                        .font(isJapanesePrompt ? CurveTheme.japaneseFont(size: 26, weight: .semibold) : .system(size: 20, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                }
                if let hint = q.hint {
                    Text(q.kind == "read" ? "这里指「\(hint)」" : hint)
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                }
            }
        }
    }

    @ViewBuilder
    private func questionContent(_ q: StarterReviewQuestion) -> some View {
        if q.kind == "listen" {
            VStack(spacing: 14) {
                if let audio = q.audio {
                    CurveAudioControls(url: audio, label: "播放单词", autoPlay: true, shortcutHint: "R")
                }
                Text("听录音，选择对应的中文意思。")
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.muted)
                ForEach(Array((q.options ?? []).enumerated()), id: \.element.id) { idx, opt in
                    Button {
                        submitAnswer(question: q, value: opt.id)
                    } label: {
                        HStack(spacing: 8) {
                            if idx < 4 {
                                ShortcutHintBadge(keys: "\(idx + 1)")
                            }
                            Text(opt.label)
                            Spacer(minLength: 0)
                        }
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy)
                }
                Button("不知道") {
                    submitAnswer(question: q, value: "")
                }
                .buttonStyle(CurveMinimalButtonStyle())
                .disabled(busy)
            }
        } else {
            VStack(alignment: .leading, spacing: 14) {
                questionSummary(q)
                if q.kind == "produce" || q.kind == "grammar-production" {
                    TargetHintView(isReview: true)
                }
                CurveAnswerForm(
                    instruction: answerInstruction(q.kind),
                    busy: busy,
                    consonantHint: q.kind == "produce" ? q.consonantHint : nil,
                    allowClear: true,
                    resetKey: q.id
                ) { ans in
                    submitAnswer(question: q, value: ans ?? "")
                }
            }
        }
    }

    private func proceedAfterFeedback() {
        appState.audio.stop()
        if let g = graded {
            state = g.result.state
            graded = nil
        }
    }

    private func questionTitle(_ kind: String) -> String {
        switch kind {
        case "listen": return "听音辨义"
        case "produce": return "看中文写日语"
        case "read": return "读音"
        case "grammar-connection": return "语法接续"
        case "grammar-production": return "语法产出"
        default: return "复习"
        }
    }

    private func answerInstruction(_ kind: String) -> String {
        switch kind {
        case "read": return "用假名或罗马字写出这个词的读音"
        case "produce": return "写出对应的日语词，可用汉字、假名或罗马字"
        case "grammar-connection": return "写出变形结果，可用汉字、假名或罗马字"
        case "grammar-production": return "按提示写出完整的日语句子，可用汉字、假名或罗马字"
        default: return "输入答案"
        }
    }

    private func row(label: String, value: String, isJapanese: Bool = false, large: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(label)
                .font(.system(size: 14))
                .foregroundStyle(CurveTheme.muted)
                .frame(width: 64, alignment: .leading)
            Text(value)
                .font(isJapanese ? CurveTheme.japaneseFont(size: large ? 22 : 17) : .system(size: 16))
                .foregroundStyle(CurveTheme.ink)
            Spacer()
        }
    }

    private func load() async {
        busy = true
        errorMessage = ""
        defer { busy = false }
        do {
            if let focus {
                let res: StarterReviewResult = try await appState.api.post("/starter-review", body: [
                    "action": "start",
                    "focus": focus,
                    "grouped": true,
                ])
                state = res.state
            } else {
                state = try await appState.api.get("/starter-review")
            }
            concepts = try? await appState.api.get("/starter-concepts")
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }

    private func submitAnswer(question: StarterReviewQuestion, value: String) {
        let elapsed = max(0, min(86_400_000, Int(Date().timeIntervalSince(questionShownAt) * 1000)))
        submit([
            "action": "answer",
            "questionId": question.id,
            "answer": value,
            "responseMs": elapsed,
        ], answeredQuestion: question, submittedAnswer: value)
    }

    private func submit(
        _ body: [String: Any],
        answeredQuestion: StarterReviewQuestion? = nil,
        submittedAnswer: String? = nil
    ) {
        guard !busy else { return }
        busy = true
        errorMessage = ""
        appState.audio.stop()
        Task {
            defer { busy = false }
            do {
                let result: StarterReviewResult = try await appState.api.post("/starter-review", body: body)
                if result.feedback != nil {
                    graded = GradedSnapshot(result: result, question: answeredQuestion, submittedAnswer: submittedAnswer)
                    concepts = try? await appState.api.get("/starter-concepts")
                } else {
                    state = result.state
                }
            } catch {
                appState.handlePossibleAuthError(error)
                if let apiErr = error as? CurveAPIError, apiErr.httpStatusCode == 409 {
                    // Recover expired preview or stale session via GET
                    if let recovered: StarterReviewState = try? await appState.api.get("/starter-review") {
                        state = recovered
                        graded = nil
                        return
                    }
                }
                errorMessage = error.localizedDescription
            }
        }
    }
}
