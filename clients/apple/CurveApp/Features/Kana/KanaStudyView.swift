import SwiftUI

struct KanaStudyView: View {
    @Environment(AppState.self) private var appState
    let initialState: KanaStudyState
    let katakana: Bool
    let onExit: () -> Void

    struct ActiveFeedback {
        let question: KanaQuestion
        let position: Int
        let result: KanaStudyFeedback
        let raw: String?
        let kana: String?
    }

    @State private var state: KanaStudyState
    @State private var feedback: ActiveFeedback?
    @State private var pending: Bool = false
    @State private var errorMessage: String = ""
    @State private var questionShownAt: Date = Date()
    @State private var autoAdvanceTask: Task<Void, Never>?

    private let initialMode: String?

    init(initialState: KanaStudyState, katakana: Bool, onExit: @escaping () -> Void) {
        self.initialState = initialState
        self.katakana = katakana
        self.onExit = onExit
        _state = State(initialValue: initialState)
        self.initialMode = initialState.lesson?.mode
    }

    private var currentQuestion: KanaQuestion? {
        feedback?.question ?? state.lesson?.question
    }

    private var position: Int {
        feedback?.position ?? state.lesson?.position ?? 1
    }

    private var exitResult: KanaExitResult? {
        initialMode == "exit" ? state.exitResult : nil
    }

    private var offerStarterChoice: Bool {
        !katakana && exitResult?.passed == true && state.starterEnabled && state.kanaBudget?.exhausted == true
    }

    private var continueLabel: String {
        if state.lesson?.question != nil { return "下一题" }
        return initialMode == "exit" ? "查看结果" : "查看小结"
    }

    private var headerTitle: String {
        if let q = currentQuestion {
            if q.reviewPreview == true { return "复习回顾" }
            switch q.kind {
            case "learn": return "新学"
            case "read": return "认读"
            case "listen": return "听辨"
            case "contrast": return "辨音"
            case "word": return katakana ? "外来词拼读" : "假名拼读"
            case "exit": return katakana ? "片假名入门验证" : "平假名阶段测试"
            default: return "学习"
            }
        }
        if exitResult != nil {
            return katakana ? "入门验证结果" : "阶段测试结果"
        }
        return "学习小结"
    }

    private var activeContrastOptions: [String] {
        guard feedback == nil, let q = currentQuestion, q.kind == "contrast" else { return [] }
        return q.options ?? []
    }

    private var primaryAudioURL: String? {
        if let fb = feedback {
            if !fb.result.correct, let audio = fb.result.audio { return audio }
            return nil
        }
        return currentQuestion?.audio
    }

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(
                exitTitle: "退出",
                title: headerTitle,
                trailingText: currentQuestion?.kind == "exit" ? "\(position) / \(state.lesson?.total ?? exitResult?.total ?? 20)" : nil,
                disabled: pending,
                onExit: {
                    autoAdvanceTask?.cancel()
                    onExit()
                }
            )

            CurvePageContainer {
                if let q = currentQuestion {
                    VStack(spacing: 16) {
                        if q.kind == "exit" && position == 1 {
                            Text("20 题答对 18 题即可通过。")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }

                        questionSection(q)

                        if !errorMessage.isEmpty {
                            Text(errorMessage)
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.incorrect)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .id(q.id)
                } else if let exitRes = exitResult {
                    CurvePanel {
                        Text("\(exitRes.passed ? "已通过" : "本次未通过")\(katakana ? "片假名入门验证" : "阶段测试")")
                            .font(.system(size: 20, weight: .bold))
                            .foregroundStyle(exitRes.passed ? CurveTheme.correct : CurveTheme.ink)
                        CurveMetricTile(title: "读对", value: "\(exitRes.correct) / \(exitRes.total)")
                        Button(offerStarterChoice ? "今天先到这里" : (katakana ? "返回片假名" : "返回今日"), action: onExit)
                            .buttonStyle(CurvePrimaryButtonStyle())
                        if offerStarterChoice {
                            Button("去开始第 1 课") {
                                appState.openStudy(.starterLesson)
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        }
                    }
                } else {
                    CurvePanel {
                        Text("这一节已完成")
                            .font(.system(size: 20, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)
                        Text("作答已保存。可以在进度页查看认读和听辨的掌握量。")
                            .font(.system(size: 15))
                            .foregroundStyle(CurveTheme.muted)
                        Button(katakana ? "返回片假名" : "返回今日", action: onExit)
                            .buttonStyle(CurvePrimaryButtonStyle())
                        if !katakana {
                            Button("看看日语影视推荐") {
                                onExit()
                                appState.selectedTab = .media
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        }
                    }
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .studyKeyboardShortcuts(
            enabled: !pending,
            canAdvance: currentQuestion?.kind == "learn" || feedback != nil,
            optionCount: activeContrastOptions.count,
            canReplayAudio: primaryAudioURL != nil,
            onAdvance: {
                if feedback != nil {
                    appState.audio.stop()
                    feedback = nil
                } else if currentQuestion?.kind == "learn" {
                    submitAnswer(nil)
                }
            },
            onChoice: { idx in
                if idx < activeContrastOptions.count {
                    submitAnswer(activeContrastOptions[idx])
                }
            },
            onReplay: {
                if let audio = primaryAudioURL {
                    appState.audio.playSequence(urls: [audio], rate: 1.0, toggle: true)
                }
            }
        )
        .onAppear {
            questionShownAt = Date()
        }
        .onChange(of: currentQuestion?.id) { _, _ in
            questionShownAt = Date()
        }
        .onDisappear {
            autoAdvanceTask?.cancel()
            appState.audio.stop()
        }
    }

    @ViewBuilder
    private func questionSection(_ q: KanaQuestion) -> some View {
        switch q.kind {
        case "learn":
            if let sokuon = q.sokuon {
                sokuonLearnCard(sokuon)
            } else {
                learnCard(q)
            }
        case "contrast":
            if let fb = feedback {
                standaloneFeedbackSection(fb)
            } else {
                contrastCard(q)
            }
        default:
            typedQuestionCard(q)
        }
    }

    private func learnCard(_ q: KanaQuestion) -> some View {
        let inputKey = KanaTypingHelper.inputKey(for: q.prompt)
        return VStack(spacing: 16) {
            if let paired = q.pairedKana {
                HStack(spacing: 24) {
                    VStack(spacing: 4) {
                        Text("片假名").font(.system(size: 13)).foregroundStyle(CurveTheme.muted)
                        Text(q.prompt ?? "")
                            .font(CurveTheme.textbookKanaFont(size: 92))
                            .foregroundStyle(CurveTheme.ink)
                    }
                    .frame(maxWidth: .infinity)
                    VStack(spacing: 4) {
                        Text("平假名").font(.system(size: 13)).foregroundStyle(CurveTheme.muted)
                        Text(paired)
                            .font(CurveTheme.textbookKanaFont(size: 92))
                            .foregroundStyle(CurveTheme.ink)
                    }
                    .frame(maxWidth: .infinity)
                }
            } else if let prompt = q.prompt {
                Text(prompt)
                    .font(CurveTheme.textbookKanaFont(size: 108))
                    .foregroundStyle(CurveTheme.ink)
                    .padding(.vertical, 6)
            }

            if let reading = q.reading {
                if let inputKey {
                    Text("读音 \(reading) · 键入 \(inputKey)")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(CurveTheme.accent)
                } else {
                    Text(reading)
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(CurveTheme.accent)
                }
            }

            if let audio = q.audio {
                CurveAudioControls(url: audio, label: "播放", shortcutHint: "R")
            }

            if let focus = q.readingFocus {
                readingFocusCard(focus)
            }

            let displayHint = q.readingFocus == nil ? q.hint : nil
            if q.origin != nil || displayHint != nil {
                CurvePanel {
                    if let origin = q.origin {
                        detailRow(label: "字源", value: origin)
                    }
                    if let hint = displayHint {
                        detailRow(label: q.pairedKana != nil ? "认读提示" : "发音提示", value: hint)
                    }
                }
            }

            if q.prompt == "あ" {
                Text("普通的「あ」键入 a。字形较小的「ぁ」键入 xa 或 la（开头是小写 L）。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
                    .multilineTextAlignment(.center)
            }

            if q.audio != nil {
                Text("听一遍，再跟读两遍。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            Button {
                submitAnswer(nil)
            } label: {
                HStack(spacing: 6) {
                    Text(pending ? "请稍等…" : "下一个")
                    ShortcutHintBadge(keys: "Enter")
                }
            }
            .buttonStyle(CurvePrimaryButtonStyle())
            .disabled(pending)
        }
    }

    private func sokuonLearnCard(_ sokuon: SokuonFocus) -> some View {
        VStack(spacing: 16) {
            CurvePanel {
                Text(sokuon.title)
                    .font(.system(size: 19, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)

                ForEach(sokuon.paragraphs, id: \.self) { para in
                    Text(para)
                        .font(.system(size: 15))
                        .foregroundStyle(CurveTheme.ink)
                        .lineSpacing(4)
                }

                Divider().overlay(CurveTheme.line)

                ForEach(sokuon.examples) { ex in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(ex.text)
                                .font(CurveTheme.japaneseFont(size: 20, weight: .medium))
                                .foregroundStyle(CurveTheme.ink)
                            Spacer()
                            Text(ex.meaning)
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }
                        Text(ex.kana)
                            .font(CurveTheme.japaneseFont(size: 15))
                            .foregroundStyle(CurveTheme.accent)
                        CurveAudioControls(url: ex.audio, label: "播放 \(ex.kana)")
                    }
                    .padding(.vertical, 4)
                }
            }

            Button(pending ? "请稍等…" : "开始辨音") {
                submitAnswer(nil)
            }
            .buttonStyle(CurvePrimaryButtonStyle())
            .disabled(pending)
        }
    }

    private func contrastCard(_ q: KanaQuestion) -> some View {
        VStack(spacing: 18) {
            if let audio = q.audio {
                CurveAudioControls(url: audio, autoPlay: true, shortcutHint: "R")
            }
            Text("听到的是哪一个？")
                .font(.system(size: 16))
                .foregroundStyle(CurveTheme.muted)

            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                ForEach(Array((q.options ?? []).enumerated()), id: \.element) { idx, option in
                    Button {
                        submitAnswer(option)
                    } label: {
                        HStack(spacing: 6) {
                            if idx < 4 {
                                ShortcutHintBadge(keys: "\(idx + 1)")
                            }
                            Text(option)
                                .font(CurveTheme.japaneseFont(size: 24, weight: .medium))
                        }
                        .frame(maxWidth: .infinity)
                        .frame(minHeight: 58)
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(pending)
                }
            }

            Button("不知道") {
                submitAnswer(nil)
            }
            .buttonStyle(CurveMinimalButtonStyle())
            .disabled(pending)
        }
    }

    private func typedQuestionCard(_ q: KanaQuestion) -> some View {
        let listening = q.kind == "listen"
        let questionAudio = listening ? q.audio : nil
        let loanword = (katakana && q.kind == "word") ? (q.prompt ?? "") : ""
        let instruction: String = {
            switch q.kind {
            case "listen": return katakana ? "建议键入听到的片假名，也可键入罗马字" : "键入听到的假名"
            case "read": return "键入这个假名单独读时的读音"
            case "word": return katakana ? "键入这个外来词的读音" : "键入这些假名连起来的读音"
            default: return "键入读音"
            }
        }()

        let nasalNote: String = {
            guard let fb = feedback, fb.result.correct else { return "" }
            return NasalBoundaryHelper.nasalFeedback(raw: fb.raw, readings: [fb.result.answer])
        }()

        let inlineRes: CurveInlineAnswerResult? = feedback.map { fb in
            CurveInlineAnswerResult(
                correct: fb.result.correct,
                submittedKana: nasalNote.isEmpty ? fb.kana : fb.result.answer,
                continueLabel: continueLabel,
                onContinue: {
                    appState.audio.stop()
                    feedback = nil
                }
            )
        }

        return VStack(spacing: 16) {
            if listening {
                if let audio = questionAudio {
                    CurveAudioControls(url: audio, autoPlay: true, shortcutHint: "R")
                }
            } else if let prompt = q.prompt {
                if q.kind == "read" {
                    Text(prompt)
                        .font(CurveTheme.textbookKanaFont(size: 100))
                        .foregroundStyle(CurveTheme.ink)
                        .padding(.vertical, 6)
                } else {
                    Text(prompt)
                        .font(CurveTheme.japaneseFont(size: 42, weight: .regular))
                        .foregroundStyle(CurveTheme.ink)
                        .multilineTextAlignment(.center)
                        .padding(.vertical, 8)
                }
            }

            if q.kind == "word", let meaning = q.meaning {
                Text(meaning)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.muted)
            }

            if loanword.contains("ー") {
                Text("「ー」把前一拍的元音延长一拍。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }
            if loanword.contains("ッ") {
                Text("小「ッ」占一拍。用罗马字输入时，通常把后面的辅音键按两次。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }
            if loanword.range(of: "[ァィゥェォャュョヮ]", options: .regularExpression) != nil {
                Text("小假名和前面的字合起来读，合起来占一拍。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }

            CurveAnswerForm(
                instruction: instruction,
                busy: pending,
                script: katakana ? .katakana : .hiragana,
                showInputGuide: q.kind != "exit",
                resetKey: q.id,
                inlineResult: inlineRes,
                onAnswer: { ans in
                    submitAnswer(ans)
                },
                inlineDetails: {
                    if let fb = feedback {
                        let comparedRaw = q.kind == "read" ? fb.raw : (fb.kana ?? fb.raw)
                        inlineFeedbackContent(fb: fb, note: nasalNote, comparedRaw: comparedRaw, questionAudio: questionAudio)
                    }
                }
            )
        }
    }

    private func inlineFeedbackContent(fb: ActiveFeedback, note: String, comparedRaw: String?, questionAudio: String?) -> some View {
        CurvePanel {
            HStack(spacing: 8) {
                Image(systemName: !note.isEmpty ? "info.circle.fill" : (fb.result.correct ? "checkmark.circle.fill" : "xmark.circle.fill"))
                    .foregroundStyle(!note.isEmpty ? CurveTheme.accent : (fb.result.correct ? CurveTheme.correct : CurveTheme.incorrect))
                Text(!note.isEmpty ? "注意「ん」的读法" : (fb.result.correct ? "答对了" : (comparedRaw?.isEmpty == false ? "读音有出入" : "来看一下答案")))
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(!note.isEmpty ? CurveTheme.ink : (fb.result.correct ? CurveTheme.correct : CurveTheme.incorrect))
            }

            if !note.isEmpty {
                Text(note)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.ink)
                    .lineSpacing(4)
            }

            if !fb.result.correct {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text("正确答案")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                        .frame(width: 68, alignment: .leading)
                    if let raw = comparedRaw, !raw.isEmpty {
                        AnswerDiffText(value: fb.result.answer, comparedWith: raw)
                    } else {
                        Text(fb.result.answer)
                            .font(CurveTheme.japaneseFont(size: 18))
                            .foregroundStyle(CurveTheme.ink)
                    }
                }
            }

            if let focus = fb.result.readingFocus {
                readingFocusCard(focus)
            } else if !fb.result.correct, let hint = fb.result.hint {
                Text(hint)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.ink)
            }

            if !fb.result.correct, let audio = fb.result.audio, audio != questionAudio {
                CurveAudioControls(url: audio, autoPlay: true)
            }
        }
    }

    private func standaloneFeedbackSection(_ fb: ActiveFeedback) -> some View {
        CurvePanel {
            HStack(spacing: 8) {
                Image(systemName: fb.result.correct ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .foregroundStyle(fb.result.correct ? CurveTheme.correct : CurveTheme.incorrect)
                Text(fb.result.correct ? "答对了" : (fb.raw?.isEmpty == false ? "读音有出入" : "来看一下答案"))
                    .font(.system(size: 19, weight: .bold))
                    .foregroundStyle(fb.result.correct ? CurveTheme.correct : CurveTheme.incorrect)
            }

            if !fb.result.correct, let raw = fb.raw, !raw.isEmpty {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text("你的答案")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                        .frame(width: 68, alignment: .leading)
                    AnswerDiffText(value: raw, comparedWith: fb.result.answer)
                }
            }

            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text("正确答案")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
                    .frame(width: 68, alignment: .leading)
                if !fb.result.correct, let raw = fb.raw, !raw.isEmpty {
                    AnswerDiffText(value: fb.result.answer, comparedWith: raw)
                } else {
                    Text(fb.result.answer)
                        .font(CurveTheme.japaneseFont(size: 18))
                        .foregroundStyle(CurveTheme.ink)
                }
            }

            if let focus = fb.result.readingFocus {
                readingFocusCard(focus)
            } else if !fb.result.correct, let hint = fb.result.hint {
                Text(hint)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.ink)
            }

            if !fb.result.correct, let audio = fb.result.audio {
                CurveAudioControls(url: audio, autoPlay: true)
            }

            if !fb.result.correct {
                Button("继续") {
                    appState.audio.stop()
                    feedback = nil
                }
                .buttonStyle(CurvePrimaryButtonStyle())
            }
        }
    }

    private func readingFocusCard(_ focus: KanaReadingFocus) -> some View {
        CurvePanel {
            Text("重点读音")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            detailRow(label: "单独读", value: "\(focus.isolatedReading)。例如 \(focus.word.kana)（\(focus.word.romaji)，\(focus.word.meaning)）。")
            detailRow(label: "作助词", value: "\(focus.particleReading)。\(focus.role)")
            if let ex = focus.example {
                let sub = ex.romaji ?? ex.text ?? ""
                detailRow(label: "例句", value: "\(ex.kana)\n\(sub)\n\(ex.meaning)")
                if let audio = ex.audio {
                    CurveAudioControls(url: audio, label: "播放例句")
                }
            }
            if let reminder = focus.reminder {
                Text(reminder)
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
    }

    private func detailRow(label: String, value: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text(label)
                .font(.system(size: 14))
                .foregroundStyle(CurveTheme.muted)
                .frame(width: 68, alignment: .leading)
            Text(value)
                .font(.system(size: 15))
                .foregroundStyle(CurveTheme.ink)
                .lineSpacing(3)
        }
    }

    private func submitAnswer(_ rawAnswer: String?) {
        guard !pending, feedback == nil, let question = currentQuestion else { return }
        pending = true
        errorMessage = ""
        appState.audio.stop()

        let trimmed = rawAnswer?.trimmingCharacters(in: .whitespacesAndNewlines)
        let previewKana: String? = trimmed.flatMap { raw -> String? in
            let converted = RomajiConverter.preview(raw, script: katakana ? .katakana : .hiragana)
            return converted == raw ? nil : converted
        }

        let elapsed = max(0, min(86_400_000, Int(Date().timeIntervalSince(questionShownAt) * 1000)))
        var body: [String: Any] = [
            "action": "answer",
            "questionId": question.id,
            "responseMs": elapsed,
        ]
        if let rawAnswer {
            body["answer"] = rawAnswer
        }

        Task {
            defer { pending = false }
            do {
                let path = katakana ? "/katakana" : "/study"
                let response: KanaStudyResult = try await appState.api.post(path, body: body)
                if let fb = response.feedback {
                    let active = ActiveFeedback(
                        question: question,
                        position: position,
                        result: fb,
                        raw: trimmed,
                        kana: previewKana
                    )
                    feedback = active
                    // Only contrast multiple-choice auto-advances on correct (per updated client-guide)
                    if question.kind == "contrast" && fb.correct {
                        autoAdvanceTask?.cancel()
                        autoAdvanceTask = Task {
                            try? await Task.sleep(nanoseconds: 1_000_000_000)
                            if !Task.isCancelled {
                                feedback = nil
                            }
                        }
                    }
                }
                state = response.state
            } catch {
                appState.handlePossibleAuthError(error)
                errorMessage = error.localizedDescription
            }
        }
    }
}
