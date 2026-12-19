import SwiftUI

struct StarterLessonView: View {
    @Environment(AppState.self) private var appState
    let onExit: () -> Void

    @State private var state: StarterState?
    @State private var concepts: StarterConceptState?
    @State private var busy: Bool = false
    @State private var errorMessage: String = ""
    @State private var stepShownAt: Date = Date()
    @State private var reportInput: ContentIssueInput? = nil
    @State private var reportKey: String = ""

    private let stages: [(id: String, label: String)] = [
        ("listen", "先听"),
        ("read", "看对话"),
        ("word", "单词读音"),
        ("dictation", "听写"),
        ("substitution", "替换"),
        ("complete", "小结"),
    ]

    var body: some View {
        let lesson = state?.lesson
        VStack(spacing: 0) {
            StudyTopBar(
                exitTitle: "返回今日",
                title: lesson?.title ?? "起步课",
                trailingText: lesson.map { "\($0.optional == true ? "选修 · " : "")第 \($0.number) 课" },
                disabled: busy,
                onExit: onExit
            )

            CurvePageContainer {
                if !errorMessage.isEmpty {
                    CurveErrorBanner(message: errorMessage, reloadLabel: "重新加载课程") {
                        Task { await load() }
                    }
                }

                if state == nil && errorMessage.isEmpty {
                    CurvePanel {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("正在加载起步课…").foregroundStyle(CurveTheme.muted)
                        }
                    }
                } else if let state {
                    if !state.eligible {
                        CurvePanel {
                            Text("完成平假名学习后开放")
                                .font(.system(size: 19, weight: .bold))
                                .foregroundStyle(CurveTheme.ink)
                            Text("通过后可学习 \(state.total) 节起步对话，练习单词读音、听写和句型替换。")
                                .font(.system(size: 15))
                                .foregroundStyle(CurveTheme.muted)
                            Button("继续平假名学习", action: onExit)
                                .buttonStyle(CurvePrimaryButtonStyle())
                        }
                    } else if let lesson {
                        stageBar(currentKind: lesson.step.kind)

                        if lesson.step.kind == "complete" {
                            summaryCard(state: state, lesson: lesson)
                        } else {
                            stepView(lesson: lesson)
                            CurvePanel {
                                ReportContentIssueView(
                                    location: .starter(lessonId: lesson.id, version: lesson.version),
                                    busy: busy,
                                    input: reportKey == "\(lesson.id):\(lesson.version)" ? reportInput : nil
                                )
                            }
                        }
                    } else {
                        summaryCard(state: state, lesson: nil)
                    }
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .task {
            await load()
        }
        .onChange(of: state?.lesson?.version) { _, _ in
            stepShownAt = Date()
        }
        .onChange(of: state?.lesson?.step.kind) { _, _ in
            reportInput = nil
            reportKey = ""
        }
    }

    private func stageBar(currentKind: String) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(stages, id: \.id) { stage in
                    let isCurrent = currentKind == stage.id || currentKind == "\(stage.id)-result"
                    Text(stage.label)
                        .font(.system(size: 13, weight: isCurrent ? .semibold : .regular))
                        .foregroundStyle(isCurrent ? CurveTheme.accent : CurveTheme.muted)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Capsule().fill(isCurrent ? CurveTheme.accentTint : Color.clear))
                }
            }
        }
    }

    @ViewBuilder
    private func stepView(lesson: StarterLesson) -> some View {
        let step = lesson.step
        switch step.kind {
        case "listen":
            CurvePanel {
                VStack(spacing: 16) {
                    Text("先听一遍对话")
                        .font(.system(size: 19, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    if let urls = step.audioList, !urls.isEmpty {
                        CurveAudioControls(urls: urls, label: "播放对话") {
                            Task {
                                _ = try? await appState.api.post("/starter-replay", body: [
                                    "lessonId": lesson.id,
                                    "audio": urls,
                                ]) as ReplayRecordResponse
                            }
                        }
                    }
                    Button(busy ? "正在保存…" : "显示对话") {
                        submit(["action": "advance", "lessonId": lesson.id, "version": lesson.version])
                    }
                    .buttonStyle(CurvePrimaryButtonStyle())
                    .disabled(busy)
                }
                .frame(maxWidth: .infinity)
            }

        case "read":
            readDialogueView(lesson: lesson, step: step)

        case "word":
            CurvePanel {
                VStack(spacing: 16) {
                    Text(step.prompt ?? "")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                        .multilineTextAlignment(.center)
                    if step.incorrect == true {
                        Text("读音有出入。可以回看对话再试一次。")
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.incorrect)
                    }
                    CurveAnswerForm(
                        instruction: "用假名或罗马字写出这个词的读音",
                        busy: busy,
                        resetKey: "\(lesson.id)-\(lesson.version)",
                        onDraft: { draft in
                            updateReportDraft(lesson: lesson, draft: draft)
                        }
                    ) { ans in
                        submitAnswer(lesson: lesson, value: ans ?? "")
                    }
                    Button("回看对话") {
                        submit(["action": "reread", "lessonId": lesson.id, "version": lesson.version])
                    }
                    .buttonStyle(CurveMinimalButtonStyle())
                    .disabled(busy)
                }
                .frame(maxWidth: .infinity)
            }

        case "word-result":
            let readingsList = [step.reading].compactMap { $0 } + (step.alternateReadings ?? [])
            let nasalNote = NasalBoundaryHelper.nasalFeedback(raw: reportInput?.submitted, readings: readingsList)
            CurvePanel {
                VStack(spacing: 14) {
                    Text(nasalNote.isEmpty ? "读音正确" : "注意「ん」的读法")
                        .font(.system(size: 19, weight: .bold))
                        .foregroundStyle(nasalNote.isEmpty ? CurveTheme.correct : CurveTheme.ink)
                    if !nasalNote.isEmpty {
                        Text(nasalNote)
                            .font(.system(size: 15))
                            .foregroundStyle(CurveTheme.ink)
                            .multilineTextAlignment(.center)
                    }
                    resultRow(label: "写法", value: step.text ?? "", isJapanese: true, large: true)
                    let readings = readingsList.joined(separator: "／")
                    resultRow(label: "读音", value: readings, isJapanese: true)
                    resultRow(label: "词义", value: step.meaning ?? "")
                    if let audio = step.audioSingle {
                        CurveAudioControls(url: audio, label: "播放单词")
                    }
                    suggestedConceptButtons(lessonId: lesson.id)
                    Button(busy ? "正在保存…" : (step.next == "word" ? "下一个单词" : "开始听写")) {
                        submit(["action": "advance", "lessonId": lesson.id, "version": lesson.version])
                    }
                    .buttonStyle(CurvePrimaryButtonStyle())
                    .disabled(busy)
                }
            }

        case "dictation", "substitution":
            let isDictation = step.kind == "dictation"
            CurvePanel {
                VStack(spacing: 14) {
                    if !isDictation, let src = step.sourceSentence {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("对照原句")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(CurveTheme.muted)
                            Text(src.text)
                                .font(CurveTheme.japaneseFont(size: 19))
                                .foregroundStyle(CurveTheme.ink)
                        }
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(RoundedRectangle(cornerRadius: 10).fill(CurveTheme.paper))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(CurveTheme.line, lineWidth: 1))
                    }
                    if !isDictation, let hint = step.patternHint, !hint.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("句型提示")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(CurveTheme.muted)
                            Text(hint)
                                .font(.system(size: 15))
                                .foregroundStyle(CurveTheme.ink)
                        }
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(RoundedRectangle(cornerRadius: 10).fill(CurveTheme.paper))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(CurveTheme.line, lineWidth: 1))
                    }
                    if isDictation, let audio = step.audioSingle {
                        CurveAudioControls(url: audio, label: "播放听写句", autoPlay: true)
                    } else if let zh = step.zh {
                        Text(zh)
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                            .multilineTextAlignment(.center)
                    }
                    if step.incorrect == true {
                        Text(isDictation
                            ? "听写有出入。可以再听一次或回看对话。"
                            : "\(TargetExpressionCopy.targetMiss)请用对话里的句型再试一次。")
                            .font(.system(size: 14))
                            .foregroundStyle(isDictation ? CurveTheme.incorrect : CurveTheme.ink)
                            .multilineTextAlignment(.center)
                    }
                    Text("可用汉字、假名或罗马字。用罗马字输入助词时，「は」键入 ha，「を」键入 wo。")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                        .multilineTextAlignment(.center)
                    CurveAnswerForm(
                        instruction: isDictation ? "键入听到的句子" : "请用本课对话里的句型写出这句话",
                        busy: busy,
                        allowClear: !isDictation,
                        resetKey: isDictation ? "\(lesson.id)-\(lesson.version)" : "\(lesson.id)-substitution",
                        onDraft: { draft in
                            updateReportDraft(lesson: lesson, draft: draft)
                        }
                    ) { ans in
                        submitAnswer(lesson: lesson, value: ans ?? "")
                    }
                    HStack(spacing: 12) {
                        Button("回看对话") {
                            submit(["action": "reread", "lessonId": lesson.id, "version": lesson.version])
                        }
                        .buttonStyle(CurveMinimalButtonStyle())
                        .disabled(busy)

                        if !isDictation {
                            Button("不知道，查看答案") {
                                submit(["action": "reveal", "lessonId": lesson.id, "version": lesson.version])
                            }
                            .buttonStyle(CurveMinimalButtonStyle())
                            .disabled(busy)
                        }
                    }
                }
                .frame(maxWidth: .infinity)
            }

        case "dictation-result", "substitution-result":
            let isDictation = step.kind == "dictation-result"
            let revealed = !isDictation && step.revealed == true
            let nasalNote = (!revealed && step.reading != nil)
                ? NasalBoundaryHelper.nasalFeedback(raw: reportInput?.submitted, readings: [step.reading!])
                : ""
            CurvePanel {
                VStack(spacing: 14) {
                    Text(!nasalNote.isEmpty ? "注意「ん」的读法" : (revealed ? "参考答案" : (isDictation ? "听写正确" : "替换练习正确")))
                        .font(.system(size: 19, weight: .bold))
                        .foregroundStyle((!nasalNote.isEmpty || revealed) ? CurveTheme.ink : CurveTheme.correct)
                    if !nasalNote.isEmpty {
                        Text(nasalNote)
                            .font(.system(size: 15))
                            .foregroundStyle(CurveTheme.ink)
                            .multilineTextAlignment(.center)
                    }
                    resultRow(label: "写法", value: step.text ?? "", isJapanese: true, large: true)
                    resultRow(label: "读音", value: step.reading ?? "", isJapanese: true)
                    resultRow(label: "句意", value: step.zh ?? "")
                    if let audio = step.audioSingle {
                        CurveAudioControls(url: audio, label: "播放句子")
                    }
                    Button(busy ? "正在保存…" : (isDictation ? "开始替换练习" : "完成本课")) {
                        submit(["action": "advance", "lessonId": lesson.id, "version": lesson.version])
                    }
                    .buttonStyle(CurvePrimaryButtonStyle())
                    .disabled(busy)
                }
            }

        default:
            EmptyView()
        }
    }

    @ViewBuilder
    private func readDialogueView(lesson: StarterLesson, step: StarterStep) -> some View {
        CurvePanel {
            Text("对话")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            if step.showLookupNotice == true {
                Text("查看学过的词，会让它更早回到复习里。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }

            ForEach(Array((step.dialogue ?? []).enumerated()), id: \.offset) { idx, line in
                VStack(alignment: .leading, spacing: 8) {
                    Text(line.reading)
                        .font(CurveTheme.japaneseFont(size: 20))
                        .foregroundStyle(CurveTheme.ink)
                        .lineSpacing(6)
                    Text(line.zh)
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)

                    if let lookups = line.lookups, !lookups.isEmpty {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(lookups) { word in
                                    Button {
                                        if word.details == nil {
                                            submit([
                                                "action": "lookup",
                                                "lessonId": lesson.id,
                                                "version": lesson.version,
                                                "itemId": word.id,
                                            ])
                                        }
                                    } label: {
                                        HStack(spacing: 4) {
                                            Text(word.text)
                                                .font(CurveTheme.japaneseFont(size: 15))
                                                .underline(!word.readingMastered && word.details == nil, pattern: .dot)
                                            if let det = word.details {
                                                Text("(\(det.reading))")
                                                    .font(CurveTheme.japaneseFont(size: 13))
                                                    .foregroundStyle(CurveTheme.accent)
                                            }
                                        }
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 6)
                                        .background(Capsule().fill(word.details != nil ? CurveTheme.accentTint : CurveTheme.paper))
                                        .overlay(Capsule().stroke(CurveTheme.line, lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)
                                    .disabled(busy)
                                }
                            }
                        }

                        ForEach(lookups.filter { $0.details != nil }) { word in
                            if let det = word.details {
                                VStack(alignment: .leading, spacing: 6) {
                                    Text("\(word.text)（\(det.reading)） · \(det.meaning)")
                                        .font(.system(size: 13))
                                        .foregroundStyle(CurveTheme.muted)
                                    WordMasteryControl(wordId: word.id, declaredUntil: det.declaredUntil)
                                }
                                .padding(10)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(RoundedRectangle(cornerRadius: 8).fill(CurveTheme.paper))
                            }
                        }
                    }

                    CurveAudioControls(url: line.audio, label: "播放第 \(idx + 1) 句")
                }
                .padding(.vertical, 6)
                if idx + 1 < (step.dialogue?.count ?? 0) {
                    Divider().overlay(CurveTheme.line)
                }
            }
        }

        if let words = step.words, !words.isEmpty {
            CurvePanel {
                Text("本课单词")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                ForEach(words) { w in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(w.reading)
                            .font(CurveTheme.japaneseFont(size: 18, weight: .medium))
                            .foregroundStyle(CurveTheme.ink)
                        Text(w.meaning)
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                        if let audio = w.audio {
                            CurveAudioControls(url: audio, label: "播放 \(w.reading)")
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }

        if let patterns = step.patterns, !patterns.isEmpty {
            CurvePanel {
                Text("本课句型")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                ForEach(patterns) { p in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(p.pattern)
                            .font(CurveTheme.japaneseFont(size: 17, weight: .medium))
                            .foregroundStyle(CurveTheme.ink)
                        Text(p.meaning)
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                    }
                }
            }
        }

        suggestedConceptButtons(lessonId: lesson.id)

        let advanceLabel: String = {
            switch step.resumeAt {
            case "word": return "开始单词读音"
            case "dictation": return "开始听写"
            case "substitution": return "继续替换练习"
            default: return "继续"
            }
        }()

        Button(busy ? "正在保存…" : advanceLabel) {
            submit(["action": "advance", "lessonId": lesson.id, "version": lesson.version])
        }
        .buttonStyle(CurvePrimaryButtonStyle())
        .disabled(busy)
    }

    private func summaryCard(state: StarterState, lesson: StarterLesson?) -> some View {
        CurvePanel {
            Text(lesson != nil ? "本课已完成" : "固定对话练习")
                .font(.system(size: 20, weight: .bold))
                .foregroundStyle(CurveTheme.ink)

            if lesson?.optional != true {
                Text("核心起步课已完成 \(state.completed) / \(state.total) 课。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            if lesson == nil && state.nextLesson?.number == 1 {
                Text("起步对话多用「です・ます」礼貌体。词典里常见的「行く」和对话里的「行きます」是同一个词的两种形式。")
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.ink)
            }

            if let notes = lesson?.step.chineseUsageNotes, !notes.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("中日词义辨析")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    ForEach(notes) { n in
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(n.form)（\(n.reading)） · \(n.meaning)")
                                .font(CurveTheme.japaneseFont(size: 15, weight: .medium))
                                .foregroundStyle(CurveTheme.ink)
                            Text(n.hint)
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }
                    }
                }
            }

            if let lessonNotes = lesson?.step.lessonNotes, !lessonNotes.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("本课要点")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    ForEach(lessonNotes, id: \.self) { note in
                        Text("• \(note)")
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.ink)
                    }
                }
            }

            if let lesson {
                suggestedConceptButtons(lessonId: lesson.id)
            }

            if let next = state.nextLesson {
                Button(busy ? "正在保存…" : "开始第 \(next.number) 课 · \(next.title)") {
                    submit(["action": "start"])
                }
                .buttonStyle(CurvePrimaryButtonStyle())
                .disabled(busy)
            } else if state.optional != nil {
                Button("进入片假名") {
                    appState.openStudy(.katakanaHome)
                }
                .buttonStyle(CurvePrimaryButtonStyle())
            } else {
                Button("返回今日", action: onExit)
                    .buttonStyle(CurvePrimaryButtonStyle())
            }

            if let opt = state.optional {
                Divider().overlay(CurveTheme.line)
                Text("选修对话练习")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Text("已完成 \(opt.completed) / \(opt.total) 课。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
                if let nextOpt = opt.nextLesson {
                    Button(busy ? "正在开始…" : "选修第 \(nextOpt.number) 课 · \(nextOpt.title)") {
                        submit(["action": "start-optional"])
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy)
                }
            }

            if state.completed > 0 {
                Button("复习词汇与语法") {
                    appState.openStudy(.starterReview(focus: nil))
                }
                .buttonStyle(CurveSecondaryButtonStyle())

                Button("起步概念手册") {
                    appState.openStudy(.starterConcepts(highlightId: nil))
                }
                .buttonStyle(CurveSecondaryButtonStyle())
            }
        }
    }

    @ViewBuilder
    private func suggestedConceptButtons(lessonId: String) -> some View {
        let suggested = concepts?.concepts.filter { $0.suggested != nil && $0.lessonIds.contains(lessonId) } ?? []
        if !suggested.isEmpty {
            VStack(spacing: 8) {
                ForEach(suggested) { c in
                    Button("\(c.suggested == "revisit" ? "建议回看" : "看看讲解") · \(c.title)") {
                        appState.openStudy(.starterConcepts(highlightId: c.id))
                    }
                    .buttonStyle(CurveSecondaryButtonStyle(tinted: true))
                }
            }
        }
    }

    private func updateReportDraft(lesson: StarterLesson, draft: String) {
        let key = "\(lesson.id):\(lesson.version)"
        let clipped = String(draft.prefix(ContentIssueInput.maxLength))
        var next = (reportKey == key ? reportInput : nil) ?? ContentIssueInput()
        next.draft = clipped.isEmpty ? nil : clipped
        reportKey = key
        reportInput = next.hasContent ? next : nil
    }

    private func resultRow(label: String, value: String, isJapanese: Bool = false, large: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(label)
                .font(.system(size: 14))
                .foregroundStyle(CurveTheme.muted)
                .frame(width: 54, alignment: .leading)
            Text(value)
                .font(isJapanese ? CurveTheme.japaneseFont(size: large ? 22 : 17) : .system(size: 16))
                .foregroundStyle(CurveTheme.ink)
            Spacer()
        }
    }

    private func load() async {
        busy = true
        errorMessage = ""
        reportInput = nil
        reportKey = ""
        defer { busy = false }
        do {
            let res: StarterState = try await appState.api.get("/starter")
            state = res
            concepts = try? await appState.api.get("/starter-concepts")
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }

    private func submitAnswer(lesson: StarterLesson, value: String) {
        let elapsed = max(0, min(86_400_000, Int(Date().timeIntervalSince(stepShownAt) * 1000)))
        submit([
            "action": "answer",
            "lessonId": lesson.id,
            "version": lesson.version,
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
                let updated: StarterState = try await appState.api.post("/starter", body: body)
                state = updated
                if body["action"] as? String == "answer", let updatedLesson = updated.lesson {
                    let key = "\(updatedLesson.id):\(updatedLesson.version)"
                    var next = (reportKey == key ? reportInput : nil) ?? ContentIssueInput()
                    next.submitted = String((body["answer"] as? String ?? "").prefix(ContentIssueInput.maxLength))
                    reportKey = key
                    reportInput = next
                }
                concepts = try? await appState.api.get("/starter-concepts")
            } catch {
                appState.handlePossibleAuthError(error)
                errorMessage = error.localizedDescription
            }
        }
    }
}

struct WordMasteryControl: View {
    @Environment(AppState.self) private var appState
    let wordId: String
    let declaredUntil: String?
    var onDeclared: ((StarterReviewResult) -> Void)? = nil

    @State private var expanded: Bool = false
    @State private var confirming: Bool = false
    @State private var saving: Bool = false
    @State private var localNextDue: String?
    @State private var errorMessage: String = ""

    private var activeUntil: String? { localNextDue ?? declaredUntil }

    var body: some View {
        DisclosureGroup("掌握设置", isExpanded: $expanded) {
            VStack(alignment: .leading, spacing: 8) {
                if let until = activeUntil {
                    Text("已声明完全掌握。下次抽查 \(CurveDateFormatter.formatShortDate(until))")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                } else if confirming {
                    Text("这个词将退出日常复习，两个月后参加首次抽查。")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.ink)
                    HStack(spacing: 10) {
                        Button(saving ? "正在保存…" : "确认声明") {
                            Task { await declareMastered() }
                        }
                        .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false))
                        .disabled(saving)

                        Button("取消") {
                            confirming = false
                            errorMessage = ""
                        }
                        .buttonStyle(CurveMinimalButtonStyle())
                        .disabled(saving)
                    }
                } else {
                    Button("已完全掌握") {
                        confirming = true
                    }
                    .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false))
                }

                if !errorMessage.isEmpty {
                    Text(errorMessage)
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.incorrect)
                }
            }
            .padding(.top, 6)
        }
        .font(.system(size: 13))
        .tint(CurveTheme.accent)
    }

    private func declareMastered() async {
        saving = true
        errorMessage = ""
        defer { saving = false }
        do {
            let result: StarterReviewResult = try await appState.api.post("/starter-review", body: [
                "action": "declare",
                "itemId": wordId,
            ])
            localNextDue = result.nextDue
            confirming = false
            onDeclared?(result)
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
