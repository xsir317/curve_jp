import SwiftUI

struct CourseStudyView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.scenePhase) private var scenePhase
    let level: CourseLevel
    let onExit: () -> Void

    @State private var state: CourseStudyState?
    @State private var busy: Bool = false
    @State private var failureMessage: String = ""
    @State private var retryPayload: [String: Any]?
    @State private var retryCooldown: Int = 0
    @State private var cooldownTask: Task<Void, Never>?
    @State private var clock = ForegroundStudyClock()
    @State private var answerCount: Int = 0
    @State private var reviewCompleted: Bool = false

    // Preserved answer & content-issue preview state (cleared only when step.id changes or reload)
    @State private var selectedChoice: String? = nil
    @State private var reportInput: ContentIssueInput? = nil

    private var session: CourseStudyState.Session? { state?.session }
    private var step: CourseStudyStep? { session?.step }
    private var feedback: CourseStudyFeedback? { step?.kind == "question" ? step?.feedback : nil }
    private var isRevealed: Bool { feedback?.accepted != nil }
    private var canContinue: Bool {
        guard let step else { return false }
        if step.kind == "card" { return true }
        return feedback?.correct == true || isRevealed
    }
    private var isBlocked: Bool { busy || retryPayload != nil || retryCooldown > 0 }
    private var timingKey: String { "\(step?.id ?? ""):\(answerCount):\(isRevealed)" }
    private var primaryAudioURLs: [String] {
        guard let step else { return [] }
        if step.kind == "card", let card = step.card {
            if !level.isTextOnly, let audio = card.audio { return [audio] }
            if !level.isTextOnly && card.kind == "scene" { return card.examples.compactMap(\.audio) }
            return []
        }
        if step.kind == "question", let q = step.question {
            if let audio = q.audio { return [audio] }
            if let clips = q.audioClips, !clips.isEmpty { return clips.map(\.audio) }
        }
        return []
    }
    private var activeChoiceOptions: [String] {
        guard let step, step.kind == "question", !canContinue, step.question?.kind == "choice" else { return [] }
        return step.question?.options ?? []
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
        .safeAreaInset(edge: .bottom) {
            if let session, let step, step.kind == "question" {
                let showReveal = (feedback != nil && feedback?.correct == false && !isRevealed)
                if showReveal || canContinue {
                    VStack(spacing: 8) {
                        if showReveal {
                            Button("查看参考答案") {
                                submit([
                                    "action": "reveal",
                                    "sessionId": session.id,
                                    "stepId": step.id,
                                    "foregroundMs": clock.elapsedMs(),
                                ])
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                            .disabled(isBlocked)
                        }
                        if canContinue {
                            let nextLabel = step.advanceLabel(hasNextStep: session.cursor + 1 < session.total)
                            Button {
                                submit([
                                    "action": "next",
                                    "sessionId": session.id,
                                    "stepId": step.id,
                                    "foregroundMs": clock.elapsedMs(),
                                ])
                            } label: {
                                HStack(spacing: 6) {
                                    Text(busy ? "请稍等…" : nextLabel)
                                    ShortcutHintBadge(keys: "Enter")
                                }
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                            .disabled(isBlocked)
                        }
                    }
                    .padding(.horizontal, CurveTheme.pagePadding)
                    .padding(.vertical, 10)
                    .frame(maxWidth: CurveTheme.pageMaxWidth)
                    .frame(maxWidth: .infinity)
                    .background(CurveTheme.paper.opacity(0.96))
                    .overlay(alignment: .top) { Divider().overlay(CurveTheme.line) }
                }
            }
        }
        .studyKeyboardShortcuts(
            enabled: !isBlocked && session != nil && step != nil,
            canAdvance: canContinue,
            optionCount: activeChoiceOptions.count,
            canReplayAudio: !primaryAudioURLs.isEmpty,
            onAdvance: {
                if let session, let step, canContinue {
                    submit([
                        "action": "next",
                        "sessionId": session.id,
                        "stepId": step.id,
                        "foregroundMs": clock.elapsedMs(),
                    ])
                }
            },
            onChoice: { idx in
                if let session, let step, idx < activeChoiceOptions.count {
                    let chosen = activeChoiceOptions[idx]
                    selectedChoice = chosen
                    submitAnswer(sessionId: session.id, stepId: step.id, value: chosen)
                }
            },
            onReplay: {
                if !primaryAudioURLs.isEmpty {
                    appState.audio.playSequence(urls: primaryAudioURLs, rate: 1.0, toggle: true)
                }
            }
        )
        .task(id: level) {
            await load()
        }
        .onChange(of: step?.id) { _, _ in
            answerCount = 0
            selectedChoice = nil
            reportInput = nil
        }
        .onChange(of: timingKey) { _, _ in
            clock.reset(active: scenePhase == .active && !isBlocked && step != nil)
        }
        .onChange(of: scenePhase) { _, phase in
            clock.setActive(phase == .active && !isBlocked && step != nil)
        }
        .onChange(of: isBlocked) { _, blocked in
            clock.setActive(scenePhase == .active && !blocked && step != nil)
        }
        .onDisappear {
            clock.setActive(false)
            cooldownTask?.cancel()
            appState.audio.stop()
        }
    }

    private func activeSessionCard(session: CourseStudyState.Session, step: CourseStudyStep) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            CurvePanel {
                if step.kind == "card", let card = step.card {
                    let isKanji = card.kind == "kanji"
                    let useJapaneseTitle = card.kind == "vocabulary" || isKanji || QuestionPromptParser.hasJapaneseScript(card.title)

                    // Level 1: Meta bar
                    HStack(spacing: 6) {
                        Text(step.reviewPreview == true ? "复习回顾" : session.title)
                        Text("·")
                        Text(cardKindLabel(card))
                        if let prio = cardPriorityLabel(card) {
                            Text(prio)
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(CurveTheme.accent)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Capsule().fill(CurveTheme.accentTint))
                        }
                    }
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)

                    // Level 2: Hero headword + subtle reading
                    VStack(alignment: .leading, spacing: 4) {
                        Text(card.title)
                            .font(useJapaneseTitle ? CurveTheme.japaneseFont(size: isKanji ? 42 : 28, weight: .semibold) : .system(size: 24, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)
                        if let reading = card.reading, reading != card.title {
                            Text(reading)
                                .font(CurveTheme.japaneseFont(size: 15))
                                .foregroundStyle(CurveTheme.muted)
                        }
                    }

                    // Levels 3–4: Audio, explanation, zhTrap, examples
                    CourseCardBody(card: card, textOnly: level.isTextOnly)

                    // Level 5: Teaching card primary CTA at content end
                    let nextLabel = step.advanceLabel(hasNextStep: session.cursor + 1 < session.total)
                    Button {
                        submit([
                            "action": "next",
                            "sessionId": session.id,
                            "stepId": step.id,
                            "foregroundMs": clock.elapsedMs(),
                        ])
                    } label: {
                        HStack(spacing: 6) {
                            Text(busy ? "请稍等…" : nextLabel)
                            ShortcutHintBadge(keys: "Enter")
                        }
                    }
                    .buttonStyle(CurvePrimaryButtonStyle())
                    .disabled(isBlocked)
                } else if step.kind == "question", let question = step.question {
                    let contextLabel = level.isMixed ? question.level : session.title
                    let modeLabel: String = {
                        if session.mode == "review" { return "到期复习" }
                        switch question.kind {
                        case "reading": return "读音"
                        case "choice": return "辨义"
                        default: return "练习"
                        }
                    }()

                    // Level 1: Meta bar
                    HStack(spacing: 6) {
                        if let contextLabel, !contextLabel.isEmpty {
                            Text(contextLabel)
                                .foregroundStyle(level.isMixed ? CurveTheme.accent : CurveTheme.muted)
                                .fontWeight(level.isMixed ? .semibold : .regular)
                            Text("·")
                        }
                        Text(modeLabel)
                    }
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)

                    CourseQuestionBody(
                        question: question,
                        isReview: session.mode == "review",
                        feedback: feedback,
                        canContinue: canContinue,
                        disabled: isBlocked,
                        selectedChoice: selectedChoice,
                        submittedAnswer: reportInput?.submitted,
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
            }
            .id(step.id)

            // Outside the main card: Mastery confirmation & Content Issue Report (study-card-footer)
            CurvePanel {
                if step.kind == "card" && step.canDeclareMastered == true {
                    FormalMasteryDeclarationView(disabled: isBlocked) {
                        submit([
                            "action": "declare",
                            "sessionId": session.id,
                            "stepId": step.id,
                            "foregroundMs": clock.elapsedMs(),
                        ])
                    }
                    Divider().overlay(CurveTheme.line)
                }
                ReportContentIssueView(
                    location: .formal(scope: level.rawValue, sessionId: session.id, stepId: step.id),
                    busy: busy,
                    input: reportInput
                )
            }
        }
    }

    private func cardKindLabel(_ card: CourseCard) -> String {
        switch card.kind {
        case "vocabulary": return "词汇"
        case "grammar": return "语法"
        case "contrast": return "辨析"
        case "kanji": return "汉字・读音"
        case "scene": return level.isTextOnly ? "场景阅读" : "场景听读"
        default: return card.kind
        }
    }

    private func cardPriorityLabel(_ card: CourseCard) -> String? {
        if card.importance == "high" { return "重点" }
        if card.importance == "low" { return "低优先" }
        return nil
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
        let elapsed = clock.elapsedMs()
        submit([
            "action": "answer",
            "sessionId": sessionId,
            "stepId": stepId,
            "attemptId": UUID().uuidString.lowercased(),
            "answer": value,
            "elapsedMs": elapsed,
            "timing": "foreground",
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
                    answerCount += 1
                }
            } catch {
                appState.handlePossibleAuthError(error)
                failureMessage = error.localizedDescription
                // Preserve exact payload (including attemptId, answer, elapsedMs, timing) for safe retry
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
            if !textOnly, let audio = card.audio {
                CurveAudioControls(url: audio, label: "播放读音", shortcutHint: "R")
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
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 10).fill(CurveTheme.paper))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(CurveTheme.accent.opacity(0.28), lineWidth: 1))
            }

            let sceneAudios = isScene ? card.examples.compactMap(\.audio) : []
            if !textOnly && !sceneAudios.isEmpty {
                CurveAudioControls(urls: sceneAudios, label: "播放整段", shortcutHint: "R")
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
    let isReview: Bool
    let feedback: CourseStudyFeedback?
    let canContinue: Bool
    let disabled: Bool
    let selectedChoice: String?
    let submittedAnswer: String?
    let resetKey: String
    let onDraft: (String) -> Void
    let onAnswer: (String?) -> Void

    @State private var clipsExpanded: Bool = false

    var body: some View {
        let parsed = QuestionPromptParser.parse(question.prompt)
        let inputInstruction: String = {
            if parsed.hero != nil { return parsed.instruction }
            if question.inputFormat == "letter-order" { return "按顺序输入字母" }
            return "键入答案"
        }()

        VStack(alignment: .leading, spacing: 14) {
            QuestionPromptHeaderView(parsed: parsed, hint: question.hint)

            if question.targetExpression == true && !canContinue {
                TargetHintView(isReview: isReview)
            }

            if let audio = question.audio {
                CurveAudioControls(url: audio, label: "播放录音", shortcutHint: "R")
            }

            if let clips = question.audioClips, !clips.isEmpty {
                CurveAudioControls(urls: clips.map(\.audio), label: "重听整段", shortcutHint: "R")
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
                if let submittedAnswer {
                    SubmittedAnswerBlock(
                        answer: submittedAnswer,
                        isJapanese: question.kind != "choice" && question.inputFormat != "letter-order"
                    )
                }
            } else if question.kind == "choice" {
                if parsed.hero != nil {
                    Text(parsed.instruction)
                        .font(.system(size: 15))
                        .foregroundStyle(CurveTheme.muted)
                }
                ForEach(Array((question.options ?? []).enumerated()), id: \.element) { idx, opt in
                    let isLastSelected = selectedChoice == opt
                    Button {
                        onAnswer(opt)
                    } label: {
                        HStack(spacing: 8) {
                            if idx < 4 {
                                ShortcutHintBadge(keys: "\(idx + 1)")
                            }
                            Text(opt)
                                .font(QuestionPromptParser.hasJapaneseScript(opt) ? CurveTheme.japaneseFont(size: 16) : .system(size: 16))
                                .multilineTextAlignment(.leading)
                            Spacer(minLength: 4)
                            if isLastSelected {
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
                CurveAnswerForm(
                    instruction: inputInstruction,
                    busy: disabled,
                    showInputGuide: question.kind == "reading",
                    inputFormat: question.inputFormat,
                    consonantHint: question.consonantHint,
                    allowClear: true,
                    resetKey: resetKey,
                    onDraft: onDraft,
                    onAnswer: onAnswer
                )
            }

            if let fb = feedback {
                VStack(alignment: .leading, spacing: 6) {
                    AnswerMessageView(
                        target: question.targetExpression == true,
                        correct: fb.correct,
                        message: fb.message,
                        revealed: fb.accepted != nil
                    )
                    if let accepted = fb.accepted, !accepted.isEmpty {
                        Text("\(question.targetExpression == true ? "本题目标" : "参考答案") · \(accepted.joined(separator: "／"))")
                            .font(question.kind != "choice" && question.inputFormat != "letter-order"
                                ? CurveTheme.japaneseFont(size: 17)
                                : .system(size: 16))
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
                Text(continuing
                    ? "这节课已暂停，进度已保存。下次有可用学习时间时可以继续。"
                    : "今天的学习时间已安排，明天可以开始新课。")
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
