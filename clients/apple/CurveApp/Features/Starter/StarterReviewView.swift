import SwiftUI

struct StarterReviewView: View {
    @Environment(AppState.self) private var appState
    let focus: String?
    let onExit: () -> Void

    @State private var state: StarterReviewState?
    @State private var graded: StarterReviewResult?
    @State private var concepts: StarterConceptState?
    @State private var busy: Bool = false
    @State private var errorMessage: String = ""
    @State private var questionShownAt: Date = Date()

    private var question: StarterReviewQuestion? { state?.session?.question }
    private var feedback: StarterReviewFeedback? { graded?.feedback }

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(
                exitTitle: "返回",
                title: "起步课复习",
                trailingText: state?.session.flatMap { s in s.question != nil ? "第 \(s.position) / \(s.total) 题" : nil },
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
                } else if let fb = feedback {
                    CurvePanel {
                        VStack(spacing: 14) {
                            Text(fb.correct ? "答对了" : "这次没有答对")
                                .font(.system(size: 20, weight: .bold))
                                .foregroundStyle(fb.correct ? CurveTheme.correct : CurveTheme.incorrect)

                            let isGrammar = fb.kind == "grammar"
                            row(label: isGrammar ? "示例答案" : "写法", value: fb.text, isJapanese: true, large: true)
                            let readings = ([fb.reading] + (fb.alternateReadings ?? [])).joined(separator: "／")
                            row(label: "读音", value: readings, isJapanese: true)
                            row(label: isGrammar ? "用法" : "词义", value: fb.meaning)

                            if let nextDue = fb.nextDue {
                                Text("\(fb.declaredUntil != nil ? "下次抽查" : "下次复习") \(CurveDateFormatter.formatReviewTime(nextDue))")
                                    .font(.system(size: 13))
                                    .foregroundStyle(CurveTheme.muted)
                            }

                            if let wordId = fb.wordId {
                                WordMasteryControl(wordId: wordId, declaredUntil: fb.declaredUntil) { result in
                                    if let next = result.nextDue, let current = graded?.feedback {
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
                                        graded = StarterReviewResult(state: result.state, feedback: updatedFb, nextDue: next)
                                    }
                                    state = result.state
                                }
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

                            Button(graded?.state.session?.question != nil ? "下一题" : "完成本轮") {
                                if let g = graded {
                                    state = g.state
                                    graded = nil
                                }
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                        }
                    }
                } else if let q = question {
                    CurvePanel {
                        Text(questionTitle(q.kind))
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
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
                                submit(["action": "start"])
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                            .disabled(busy)
                        } else if let nextDue = state.nextDue {
                            Text("下次复习 \(CurveDateFormatter.formatReviewTime(nextDue))")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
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
        .task {
            await load()
        }
        .onChange(of: question?.id) { _, _ in
            questionShownAt = Date()
        }
    }

    @ViewBuilder
    private func questionContent(_ q: StarterReviewQuestion) -> some View {
        if q.kind == "listen" {
            VStack(spacing: 14) {
                if let audio = q.audio {
                    CurveAudioControls(url: audio, label: "播放单词", autoPlay: true)
                }
                Text("听录音，选择对应的中文意思。")
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.muted)
                ForEach(q.options ?? []) { opt in
                    Button(opt.label) {
                        submitAnswer(questionId: q.id, value: opt.id)
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy)
                }
                Button("不知道") {
                    submitAnswer(questionId: q.id, value: "")
                }
                .buttonStyle(CurveMinimalButtonStyle())
                .disabled(busy)
            }
        } else {
            let isJapanesePrompt = q.kind == "read" || q.kind == "grammar-connection"
            VStack(spacing: 14) {
                if let prompt = q.prompt {
                    Text(prompt)
                        .font(isJapanesePrompt ? CurveTheme.japaneseFont(size: 24, weight: .medium) : .system(size: 20, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                        .multilineTextAlignment(.center)
                }
                if let hint = q.hint {
                    Text(q.kind == "read" ? "这里指「\(hint)」" : hint)
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                }
                CurveAnswerForm(
                    instruction: answerInstruction(q.kind),
                    busy: busy,
                    resetKey: q.id
                ) { ans in
                    submitAnswer(questionId: q.id, value: ans ?? "")
                }
            }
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
                let res: StarterReviewResult = try await appState.api.post("/starter-review", body: ["action": "start", "focus": focus])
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

    private func submitAnswer(questionId: String, value: String) {
        let elapsed = max(0, min(86_400_000, Int(Date().timeIntervalSince(questionShownAt) * 1000)))
        submit([
            "action": "answer",
            "questionId": questionId,
            "answer": value,
            "responseMs": elapsed,
        ])
    }

    private func submit(_ body: [String: Any]) {
        guard !busy else { return }
        busy = true
        errorMessage = ""
        appState.audio.stop()
        Task {
            defer { busy = false }
            do {
                let result: StarterReviewResult = try await appState.api.post("/starter-review", body: body)
                if result.feedback != nil {
                    graded = result
                    concepts = try? await appState.api.get("/starter-concepts")
                } else {
                    state = result.state
                }
            } catch {
                appState.handlePossibleAuthError(error)
                errorMessage = error.localizedDescription
            }
        }
    }
}
