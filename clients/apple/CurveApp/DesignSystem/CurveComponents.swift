import SwiftUI

// MARK: - Centered Book-like Page Container

struct CurvePageContainer<Content: View>: View {
    let maxWidth: CGFloat
    @ViewBuilder let content: () -> Content

    init(maxWidth: CGFloat = CurveTheme.pageMaxWidth, @ViewBuilder content: @escaping () -> Content) {
        self.maxWidth = maxWidth
        self.content = content
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                content()
            }
            .frame(maxWidth: maxWidth, alignment: .leading)
            .padding(.horizontal, CurveTheme.pagePadding)
            .padding(.vertical, 20)
            .frame(maxWidth: .infinity)
        }
        .background(CurveTheme.paper.ignoresSafeArea())
    }
}

// MARK: - Surface Panel Card

struct CurvePanel<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(
            RoundedRectangle(cornerRadius: CurveTheme.cardRadius)
                .fill(CurveTheme.surface)
        )
        .overlay(
            RoundedRectangle(cornerRadius: CurveTheme.cardRadius)
                .stroke(CurveTheme.line, lineWidth: 1)
        )
    }
}

// MARK: - Study Header Bar (Hidden main navigation during active lessons)

struct StudyTopBar: View {
    let exitTitle: String
    let title: String
    var trailingText: String? = nil
    var disabled: Bool = false
    let onExit: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Button(exitTitle, action: onExit)
                    .buttonStyle(CurveMinimalButtonStyle())
                    .disabled(disabled)
                Text(title)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: 8)
                if let trailingText {
                    Text(trailingText)
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                        .monospacedDigit()
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: CurveTheme.pageMaxWidth)
            .frame(maxWidth: .infinity)
            .background(CurveTheme.paper)

            Divider().overlay(CurveTheme.line)
        }
    }
}

// MARK: - Progress Meter Bar

struct CurveMeter: View {
    let label: String
    let value: Int
    let total: Int
    var suffix: String = ""

    private var progress: Double {
        guard total > 0 else { return 0 }
        return min(1, max(0, Double(value) / Double(total)))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(label)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.ink)
                Spacer()
                Text("\(value) / \(total)\(suffix)")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
                    .monospacedDigit()
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(CurveTheme.accentTint)
                    Capsule()
                        .fill(CurveTheme.accent)
                        .frame(width: geo.size.width * progress)
                }
            }
            .frame(height: 8)
        }
    }
}

// MARK: - Metric Box

struct CurveMetricTile: View {
    let title: String
    let value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.system(size: 13))
                .foregroundStyle(CurveTheme.muted)
            Text(value)
                .font(.system(size: 21, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
                .monospacedDigit()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12)
        .padding(.vertical, 11)
        .background(
            RoundedRectangle(cornerRadius: CurveTheme.controlRadius)
                .fill(CurveTheme.paper)
        )
    }
}

// MARK: - Error Message & Reload Banner

struct CurveErrorBanner: View {
    let message: String
    var reloadLabel: String? = nil
    var onReload: (() -> Void)? = nil

    var body: some View {
        CurvePanel {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: "exclamationmark.circle")
                    .foregroundStyle(CurveTheme.incorrect)
                Text(message)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.incorrect)
            }
            if let reloadLabel, let onReload {
                Button(reloadLabel, action: onReload)
                    .buttonStyle(CurveSecondaryButtonStyle())
            }
        }
    }
}

// MARK: - Audio Controls (1.0x + 0.75x Slow, AutoPlay, Completion Callback)

struct CurveAudioControls: View {
    @Environment(AppState.self) private var appState
    let urls: [String]
    var label: String = "播放"
    var autoPlay: Bool = false
    var onComplete: (() -> Void)? = nil

    @State private var didAutoPlay = false

    init(url: String, label: String = "播放", autoPlay: Bool = false, onComplete: (() -> Void)? = nil) {
        self.urls = [url]
        self.label = label
        self.autoPlay = autoPlay
        self.onComplete = onComplete
    }

    init(urls: [String], label: String = "播放", autoPlay: Bool = false, onComplete: (() -> Void)? = nil) {
        self.urls = urls
        self.label = label
        self.autoPlay = autoPlay
        self.onComplete = onComplete
    }

    private var controlKey: String { urls.joined(separator: "|") }
    private var isThisActive: Bool { appState.audio.activeKey == controlKey }

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                Button {
                    appState.audio.playSequence(urls: urls, rate: 1.0, key: controlKey, onComplete: onComplete)
                } label: {
                    HStack(spacing: 6) {
                        if isThisActive && appState.audio.isLoading {
                            ProgressView().controlSize(.small)
                        } else {
                            Image(systemName: isThisActive && appState.audio.isPlaying ? "speaker.wave.2.fill" : "play.fill")
                        }
                        Text(autoPlay ? "再听一次" : label)
                    }
                }
                .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false, tinted: true))
                .accessibilityLabel(autoPlay ? "再听一次" : label)

                Button {
                    appState.audio.playSequence(urls: urls, rate: 0.75, key: controlKey, onComplete: onComplete)
                } label: {
                    Text("慢速 0.75×")
                }
                .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false))
                .accessibilityLabel("慢速\(label)")
            }

            if let err = appState.audio.errorMessage, isThisActive || appState.audio.activeKey == nil {
                Text(err)
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
        .onAppear {
            if autoPlay && !didAutoPlay {
                didAutoPlay = true
                appState.audio.playSequence(urls: urls, rate: 1.0, key: controlKey, onComplete: onComplete)
            }
        }
    }
}

// MARK: - Japanese Answer Form with Live Romaji Preview, Inline Feedback & Small Kana Guide

struct CurveInlineAnswerResult {
    let correct: Bool
    let submittedKana: String?
    let continueLabel: String
    let onContinue: () -> Void
}

struct CurveAnswerForm<InlineDetails: View>: View {
    let instruction: String
    let busy: Bool
    var script: RomajiConverter.Script = .hiragana
    var showInputGuide: Bool = true
    var inputFormat: String? = nil
    var allowClear: Bool = false
    var resetKey: String = ""
    var inlineResult: CurveInlineAnswerResult? = nil
    var onDraft: ((String) -> Void)? = nil
    let onAnswer: (String?) -> Void
    @ViewBuilder let inlineDetails: () -> InlineDetails

    @State private var input: String = ""
    @State private var showGuide: Bool = false
    @FocusState private var focused: Bool

    private var answered: Bool { inlineResult != nil }
    private var isLetterOrder: Bool { inputFormat == "letter-order" }

    private var preview: String {
        guard !isLetterOrder else { return "" }
        let converted = RomajiConverter.preview(input, script: script)
        return converted == input ? "" : converted
    }

    private var smallKana: (a: String, ya: String, tsu: String) {
        script == .katakana ? ("ァ", "ャ", "ッ") : ("ぁ", "ゃ", "っ")
    }

    private var borderColor: Color {
        if let res = inlineResult {
            return res.correct ? CurveTheme.correct : CurveTheme.incorrect
        }
        return focused ? CurveTheme.accent : CurveTheme.muted.opacity(0.6)
    }

    var body: some View {
        VStack(spacing: 10) {
            Text(instruction)
                .font(.system(size: 15))
                .foregroundStyle(CurveTheme.muted)
                .multilineTextAlignment(.center)

            if !isLetterOrder && showInputGuide && !answered {
                DisclosureGroup(isExpanded: $showGuide) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("用日语输入法的罗马字布局，或直接在答题框键入。单独输入小假名时，先按 x 或小写 l。例如 xa 或 la 输入「\(smallKana.a)」，xya 或 lya 输入「\(smallKana.ya)」。")
                        Text("小「\(smallKana.tsu)」可以用 xtu 或 ltu 输入。在常见词里也可以把后面开头的辅音键按两次。")
                        if script == .katakana {
                            Text("长音符号「ー」可以用 - 输入，例如 su-pa- 输入「スーパー」。")
                        }
                    }
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
                    .padding(.top, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                } label: {
                    Text("小假名怎么输入？")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(CurveTheme.accent)
                }
                .tint(CurveTheme.accent)
            }

            HStack(spacing: 6) {
                TextField(
                    "",
                    text: $input,
                    prompt: Text(isLetterOrder ? "输入字母顺序（如 ACBD）" : "输入假名或罗马字")
                        .foregroundStyle(CurveTheme.muted)
                )
                .font(isLetterOrder ? .system(size: 20, weight: .medium, design: .monospaced) : CurveTheme.japaneseFont(size: 20))
                .multilineTextAlignment(.center)
                #if os(iOS)
                .textInputAutocapitalization(isLetterOrder ? .characters : .never)
                .keyboardType(isLetterOrder ? .asciiCapable : .default)
                #endif
                .autocorrectionDisabled(true)
                .submitLabel(.done)
                .focused($focused)
                .disabled(busy || answered)
                .onChange(of: input) { _, newValue in
                    onDraft?(newValue)
                }
                .onSubmit {
                    submitInput()
                }

                if allowClear && !input.isEmpty && !answered {
                    Button {
                        input = ""
                        onDraft?("")
                        focused = true
                    } label: {
                        Text("×")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundStyle(CurveTheme.muted)
                            .frame(width: 36, height: 36)
                    }
                    .buttonStyle(.plain)
                    .disabled(busy)
                    .accessibilityLabel("清空答案")
                }
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 50)
            .background(
                RoundedRectangle(cornerRadius: CurveTheme.controlRadius)
                    .fill(CurveTheme.paper)
            )
            .overlay(
                RoundedRectangle(cornerRadius: CurveTheme.controlRadius)
                    .stroke(borderColor, lineWidth: (focused || answered) ? 1.5 : 1)
            )

            if let result = inlineResult {
                if !isLetterOrder, let kana = result.submittedKana, !kana.isEmpty {
                    Text(kana)
                        .font(CurveTheme.japaneseFont(size: 16, weight: .medium))
                        .foregroundStyle(CurveTheme.accent)
                }
                inlineDetails()
                Button(result.continueLabel, action: result.onContinue)
                    .buttonStyle(CurvePrimaryButtonStyle())
            } else {
                if !isLetterOrder {
                    Text(preview.isEmpty ? " " : preview)
                        .font(CurveTheme.japaneseFont(size: 16, weight: .medium))
                        .foregroundStyle(CurveTheme.accent)
                        .frame(minHeight: 22)
                }

                HStack(spacing: 10) {
                    Button("不知道") {
                        onAnswer(nil)
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy)
                    .frame(maxWidth: 130)

                    Button(busy ? "正在确认…" : "确认") {
                        submitInput()
                    }
                    .buttonStyle(CurvePrimaryButtonStyle())
                    .disabled(busy)
                }
            }
        }
        .onAppear {
            if !answered {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    focused = true
                }
            }
        }
        .onChange(of: resetKey) { _, _ in
            input = ""
            onDraft?("")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                if !answered { focused = true }
            }
        }
    }

    private func submitInput() {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !busy, !answered else { return }
        onAnswer(trimmed)
    }
}

extension CurveAnswerForm where InlineDetails == EmptyView {
    init(
        instruction: String,
        busy: Bool,
        script: RomajiConverter.Script = .hiragana,
        showInputGuide: Bool = true,
        inputFormat: String? = nil,
        allowClear: Bool = false,
        resetKey: String = "",
        onDraft: ((String) -> Void)? = nil,
        onAnswer: @escaping (String?) -> Void
    ) {
        self.instruction = instruction
        self.busy = busy
        self.script = script
        self.showInputGuide = showInputGuide
        self.inputFormat = inputFormat
        self.allowClear = allowClear
        self.resetKey = resetKey
        self.inlineResult = nil
        self.onDraft = onDraft
        self.onAnswer = onAnswer
        self.inlineDetails = { EmptyView() }
    }
}

// MARK: - Character-Level Answer Diff View

struct AnswerDiffText: View {
    let value: String
    let comparedWith: String

    var body: some View {
        let seg = AnswerDiffSegment.compute(value: value, comparedWith: comparedWith)
        HStack(spacing: 0) {
            if !seg.prefix.isEmpty {
                Text(seg.prefix)
            }
            if !seg.difference.isEmpty {
                Text(seg.difference)
                    .fontWeight(.bold)
                    .foregroundStyle(CurveTheme.accent)
                    .padding(.horizontal, 3)
                    .background(
                        RoundedRectangle(cornerRadius: 4)
                            .fill(CurveTheme.accentTint)
                    )
            }
            if !seg.suffix.isEmpty {
                Text(seg.suffix)
            }
        }
        .font(CurveTheme.japaneseFont(size: 18))
    }
}

// MARK: - Unified Content Issue Report Form (with Input Preview)

struct ReportContentIssueView: View {
    @Environment(AppState.self) private var appState
    let location: ContentIssueLocation
    let busy: Bool
    let input: ContentIssueInput?

    @State private var expanded: Bool = false
    @State private var kind: String = ""
    @State private var note: String = ""
    @State private var status: String = "idle" // idle | saving | saved
    @State private var errorMessage: String = ""

    private var hasInput: Bool { input?.hasContent == true }

    var body: some View {
        DisclosureGroup("报告内容问题", isExpanded: $expanded) {
            VStack(alignment: .leading, spacing: 10) {
                if status == "saved" {
                    Text("已记录。你可以继续学习。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.correct)
                } else {
                    Text("提交时会附带当前内容和判分信息\(hasInput ? "，以及下方显示的本题输入。" : "。")")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)

                    if let input, input.hasContent {
                        VStack(alignment: .leading, spacing: 6) {
                            if let submitted = input.submitted {
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Text("已提交答案")
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundStyle(CurveTheme.muted)
                                    Text(submitted.isEmpty ? "（空白）" : submitted)
                                        .font(CurveTheme.japaneseFont(size: 14))
                                        .foregroundStyle(CurveTheme.ink)
                                }
                            }
                            if let draft = input.draft {
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Text("输入框里的内容")
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundStyle(CurveTheme.muted)
                                    Text(draft)
                                        .font(CurveTheme.japaneseFont(size: 14))
                                        .foregroundStyle(CurveTheme.ink)
                                }
                            }
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(RoundedRectangle(cornerRadius: 8).fill(CurveTheme.paper))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(CurveTheme.line, lineWidth: 1))
                    }

                    VStack(alignment: .leading, spacing: 6) {
                        Text("问题类型")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        HStack(spacing: 8) {
                            ForEach([("audio", "音频或发音"), ("text", "文字或答案"), ("other", "其他问题")], id: \.0) { code, label in
                                let selected = kind == code
                                Button(label) {
                                    kind = code
                                    errorMessage = ""
                                }
                                .font(.system(size: 13, weight: selected ? .semibold : .regular))
                                .foregroundStyle(selected ? CurveTheme.accent : CurveTheme.ink)
                                .frame(maxWidth: .infinity, minHeight: 38)
                                .background(RoundedRectangle(cornerRadius: 8).fill(selected ? CurveTheme.accentTint : CurveTheme.paper))
                                .overlay(RoundedRectangle(cornerRadius: 8).stroke(selected ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                                .buttonStyle(.plain)
                                .disabled(busy || status == "saving")
                            }
                        }
                    }

                    TextField("补充说明（可选，可注明是哪一句或哪个词）", text: $note, axis: .vertical)
                        .lineLimit(2...4)
                        .textFieldStyle(.plain)
                        .padding(10)
                        .background(RoundedRectangle(cornerRadius: 8).fill(CurveTheme.paper))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(CurveTheme.line, lineWidth: 1))
                        .disabled(busy || status == "saving")

                    if !errorMessage.isEmpty {
                        Text(errorMessage)
                            .font(.system(size: 13))
                            .foregroundStyle(CurveTheme.incorrect)
                    }

                    Button(status == "saving" ? "正在提交…" : "提交问题") {
                        Task { await submit() }
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy || status == "saving")
                }
            }
            .padding(.top, 8)
        }
        .font(.system(size: 14, weight: .medium))
        .tint(CurveTheme.accent)
        .onChange(of: location.resetIdentity) { _, _ in
            expanded = false
            kind = ""
            note = ""
            status = "idle"
            errorMessage = ""
        }
    }

    private func submit() async {
        guard !kind.isEmpty else {
            errorMessage = "请先选择问题类型。"
            return
        }
        guard !busy, status != "saving", status != "saved" else { return }
        status = "saving"
        errorMessage = ""
        var body = location.baseDictionary()
        body["kind"] = kind
        let trimmedNote = note.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedNote.isEmpty {
            body["note"] = String(trimmedNote.prefix(200))
        }
        if let inputDict = input?.toDictionary() {
            body["input"] = inputDict
        }
        do {
            let _: ContentIssueResponse = try await appState.api.post("/content-issues", body: body)
            status = "saved"
        } catch {
            appState.handlePossibleAuthError(error)
            status = "idle"
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - Outside Input Reminder (Media Recommendations Link)

struct OutsideInputReminderView: View {
    let onOpenMedia: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Curve 帮你记忆和巩固。要听懂、读懂日语，还需要多接触真实日语内容。")
                .font(.system(size: 14))
                .foregroundStyle(CurveTheme.muted)
            Button("看看日语影视推荐 →", action: onOpenMedia)
                .buttonStyle(.plain)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(CurveTheme.accent)
                .underline()
        }
        .padding(.top, 4)
    }
}
