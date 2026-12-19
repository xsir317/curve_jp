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

// MARK: - Desktop-only Keyboard Shortcut Hint Badge (hidden on iOS/iPadOS)

struct ShortcutHintBadge: View {
    let keys: String

    var body: some View {
        #if os(macOS)
        Text(keys)
            .font(.system(size: 11, weight: .semibold, design: .monospaced))
            .foregroundStyle(CurveTheme.muted)
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .background(
                RoundedRectangle(cornerRadius: 4)
                    .fill(CurveTheme.paper.opacity(0.9))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 4)
                    .stroke(CurveTheme.line, lineWidth: 1)
            )
            .accessibilityHidden(true)
        #else
        EmptyView()
        #endif
    }
}

#if os(macOS)
import AppKit
#endif

struct StudyKeyboardShortcutsModifier: ViewModifier {
    let enabled: Bool
    let canAdvance: Bool
    let optionCount: Int
    let canReplayAudio: Bool
    let onAdvance: (() -> Void)?
    let onChoice: ((Int) -> Void)?
    let onReplay: (() -> Void)?

    func body(content: Content) -> some View {
        #if os(macOS)
        content
            .onKeyPress(phases: .down) { press in
                guard enabled, press.modifiers.isEmpty else { return .ignored }
                // Never intercept keyboard input while a text field / IME editor is first responder
                if let responder = NSApp.keyWindow?.firstResponder, responder is NSTextView {
                    return .ignored
                }
                if press.key == .return {
                    if canAdvance, let onAdvance {
                        onAdvance()
                        return .handled
                    }
                    return .ignored
                }
                let chars = press.characters
                if optionCount > 0, chars.count == 1, let digit = Int(chars), (1...4).contains(digit), digit <= optionCount, let onChoice {
                    onChoice(digit - 1)
                    return .handled
                }
                if canReplayAudio, (chars == "r" || chars == "R"), let onReplay {
                    onReplay()
                    return .handled
                }
                return .ignored
            }
        #else
        content
        #endif
    }
}

extension View {
    func studyKeyboardShortcuts(
        enabled: Bool = true,
        canAdvance: Bool = false,
        optionCount: Int = 0,
        canReplayAudio: Bool = false,
        onAdvance: (() -> Void)? = nil,
        onChoice: ((Int) -> Void)? = nil,
        onReplay: (() -> Void)? = nil
    ) -> some View {
        modifier(StudyKeyboardShortcutsModifier(
            enabled: enabled,
            canAdvance: canAdvance,
            optionCount: optionCount,
            canReplayAudio: canReplayAudio,
            onAdvance: onAdvance,
            onChoice: onChoice,
            onReplay: onReplay
        ))
    }
}

// MARK: - Audio Controls (1.0x + 0.75x Slow, Play/Pause Toggle, AutoPlay, Completion Callback)

struct CurveAudioControls: View {
    @Environment(AppState.self) private var appState
    let urls: [String]
    var label: String = "播放"
    var autoPlay: Bool = false
    var shortcutHint: String? = nil
    var onComplete: (() -> Void)? = nil

    @State private var didAutoPlay = false

    init(
        url: String,
        label: String = "播放",
        autoPlay: Bool = false,
        shortcutHint: String? = nil,
        onComplete: (() -> Void)? = nil
    ) {
        self.urls = [url]
        self.label = label
        self.autoPlay = autoPlay
        self.shortcutHint = shortcutHint
        self.onComplete = onComplete
    }

    init(
        urls: [String],
        label: String = "播放",
        autoPlay: Bool = false,
        shortcutHint: String? = nil,
        onComplete: (() -> Void)? = nil
    ) {
        self.urls = urls
        self.label = label
        self.autoPlay = autoPlay
        self.shortcutHint = shortcutHint
        self.onComplete = onComplete
    }

    private var controlKey: String { urls.joined(separator: "|") }
    private var isThisActive: Bool { appState.audio.activeKey == controlKey }
    private var normalPlaying: Bool { isThisActive && appState.audio.playingMode == "normal" && (appState.audio.isPlaying || appState.audio.isLoading) }
    private var slowPlaying: Bool { isThisActive && appState.audio.playingMode == "slow" && (appState.audio.isPlaying || appState.audio.isLoading) }
    private var normalLabel: String { autoPlay ? "再听一次" : label }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Button {
                    appState.audio.playSequence(urls: urls, rate: 1.0, key: controlKey, toggle: true, onComplete: onComplete)
                } label: {
                    HStack(spacing: 6) {
                        if normalPlaying && appState.audio.isLoading {
                            ProgressView().controlSize(.small)
                        } else {
                            Image(systemName: normalPlaying ? "pause.fill" : "play.fill")
                                .font(.system(size: 12))
                        }
                        Text(normalPlaying ? "暂停" : normalLabel)
                        if let shortcutHint {
                            ShortcutHintBadge(keys: shortcutHint)
                        }
                    }
                }
                .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false, tinted: true))
                .accessibilityLabel(normalPlaying ? "暂停\(normalLabel)" : normalLabel)

                Button {
                    appState.audio.playSequence(urls: urls, rate: 0.75, key: controlKey, toggle: true, onComplete: onComplete)
                } label: {
                    HStack(spacing: 5) {
                        if slowPlaying && appState.audio.isLoading {
                            ProgressView().controlSize(.small)
                        } else {
                            Image(systemName: slowPlaying ? "pause.fill" : "play.fill")
                                .font(.system(size: 12))
                        }
                        Text(slowPlaying ? "暂停" : "慢速 0.75×")
                    }
                }
                .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false))
                .accessibilityLabel(slowPlaying ? "暂停慢速\(label)" : "慢速\(label)")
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

// MARK: - Five-Level Question Prompt Header & Target Expression Helpers

enum TargetExpressionCopy {
    static let targetMiss = "你的作答与本题目标表达不一致。其他说法也可能成立。"
}

struct TargetHintView: View {
    let isReview: Bool

    var body: some View {
        Text(isReview ? "请回忆本题要复习的词汇或语法。" : "请用本课所学的词汇或语法作答。")
            .font(.system(size: 13))
            .foregroundStyle(CurveTheme.muted)
    }
}

struct AnswerMessageView: View {
    let target: Bool
    let correct: Bool
    let message: String
    let revealed: Bool

    var body: some View {
        if target && !correct {
            VStack(alignment: .leading, spacing: 6) {
                Text("\(TargetExpressionCopy.targetMiss)\(revealed ? "" : "请再试一次。")")
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.ink)
                if revealed && !message.isEmpty {
                    Text(message)
                        .font(.system(size: 15))
                        .foregroundStyle(CurveTheme.ink)
                }
            }
        } else {
            Text(message)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(correct ? CurveTheme.correct : CurveTheme.incorrect)
        }
    }
}

struct QuestionPromptHeaderView: View {
    let parsed: ParsedQuestionPrompt
    let hint: String?

    private var combinedSupport: String? {
        let parts = [parsed.support, hint].compactMap { s -> String? in
            guard let s, !s.isEmpty else { return nil }
            return s
        }
        return parts.isEmpty ? nil : parts.joined(separator: "\n")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let hero = parsed.hero {
                heroTextView(hero: hero, focusChar: parsed.focusChar, isSentence: parsed.heroKind == .sentence)
                if let support = combinedSupport {
                    Text(support)
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                        .lineSpacing(4)
                }
            } else {
                let lines = parsed.instruction.components(separatedBy: "\n")
                ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                    let isJa = QuestionPromptParser.hasJapaneseScript(line)
                    Text(line)
                        .font(isJa ? CurveTheme.japaneseFont(size: 20, weight: .medium) : .system(size: 16, weight: .medium))
                        .foregroundStyle(CurveTheme.ink)
                        .lineSpacing(6)
                }
                if let hint, !hint.isEmpty {
                    Text(hint)
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                        .lineSpacing(4)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func heroTextView(hero: String, focusChar: String?, isSentence: Bool) -> some View {
        let font = CurveTheme.japaneseFont(size: isSentence ? 22 : 28, weight: .semibold)
        if let focus = focusChar, !focus.isEmpty, let range = hero.range(of: focus) {
            let prefix = String(hero[..<range.lowerBound])
            let match = String(hero[range])
            let suffix = String(hero[range.upperBound...])
            (
                Text(prefix).foregroundStyle(CurveTheme.ink)
                + Text(match).foregroundStyle(CurveTheme.accent).underline()
                + Text(suffix).foregroundStyle(CurveTheme.ink)
            )
            .font(font)
            .lineSpacing(6)
        } else {
            Text(hero)
                .font(font)
                .foregroundStyle(CurveTheme.ink)
                .lineSpacing(6)
        }
    }
}

struct SubmittedAnswerBlock: View {
    let answer: String
    let isJapanese: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text("你的作答")
                .font(.system(size: 13))
                .foregroundStyle(CurveTheme.muted)
            Text(answer.isEmpty ? "（未作答）" : answer)
                .font(isJapanese ? CurveTheme.japaneseFont(size: 17) : .system(size: 16))
                .foregroundStyle(CurveTheme.ink)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(RoundedRectangle(cornerRadius: 8).fill(CurveTheme.paper))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(CurveTheme.line, lineWidth: 1))
    }
}

// MARK: - Formal Mastery Declaration (Outside Card with Explicit Confirmation)

struct FormalMasteryDeclarationView: View {
    let disabled: Bool
    let onDeclare: () -> Void

    @State private var expanded: Bool = false
    @State private var confirming: Bool = false

    var body: some View {
        DisclosureGroup("掌握设置", isExpanded: $expanded) {
            VStack(alignment: .leading, spacing: 10) {
                if confirming {
                    Text("这个知识点将退出日常复习，两个月后抽查一次。")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                    HStack(spacing: 10) {
                        Button("确认声明") {
                            confirming = false
                            onDeclare()
                        }
                        .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false))
                        .disabled(disabled)

                        Button("取消") {
                            confirming = false
                        }
                        .buttonStyle(CurveMinimalButtonStyle())
                        .disabled(disabled)
                    }
                } else {
                    Button("已完全掌握") {
                        confirming = true
                    }
                    .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false))
                    .disabled(disabled)
                }
            }
            .padding(.top, 8)
        }
        .font(.system(size: 14, weight: .medium))
        .tint(CurveTheme.accent)
    }
}

// MARK: - Japanese Answer Form with Live Romaji Preview, Nasal Guide, Consonant Hint & Small Kana Guide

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
    var consonantHint: String? = nil
    var allowClear: Bool = false
    var resetKey: String = ""
    var inlineResult: CurveInlineAnswerResult? = nil
    var onDraft: ((String) -> Void)? = nil
    let onAnswer: (String?) -> Void
    @ViewBuilder let inlineDetails: () -> InlineDetails

    @State private var input: String = ""
    @State private var showGuide: Bool = false
    @State private var showConsonantGuideBanner: Bool = false
    @FocusState private var focused: Bool

    private var consonantGuideSeenKey: String { "curve.consonant-guide.v2.seen" }

    private var answered: Bool { inlineResult != nil }
    private var isLetterOrder: Bool { inputFormat == "letter-order" }

    private var preview: String {
        guard !isLetterOrder else { return "" }
        let converted = RomajiConverter.preview(input, script: script)
        return converted == input ? "" : converted
    }

    private var nasalGuideText: String? {
        guard !isLetterOrder, !answered else { return nil }
        return NasalBoundaryHelper.nasalGuideMessage(input, script: script)
    }

    private var smallKana: (a: String, ya: String, tsu: String) {
        script == .katakana ? ("ァ", "ャ", "ッ") : ("ぁ", "ゃ", "っ")
    }

    private var placeholderText: String {
        if let consonantHint, !consonantHint.isEmpty {
            return consonantHint
        }
        return isLetterOrder ? "输入字母顺序（如 ACBD）" : "输入假名或罗马字"
    }

    private var borderColor: Color {
        if let res = inlineResult {
            return res.correct ? CurveTheme.correct : CurveTheme.incorrect
        }
        return focused ? CurveTheme.accent : CurveTheme.muted.opacity(0.6)
    }

    var body: some View {
        VStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 6) {
                Text(instruction)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)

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

                if let consonantHint, !consonantHint.isEmpty, showConsonantGuideBanner, !answered {
                    Text("灰色字母提示罗马字的首字母和后续辅音。请填写完整答案。")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                }
            }

            HStack(spacing: 6) {
                TextField(
                    "",
                    text: $input,
                    prompt: Text(placeholderText)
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
                .accessibilityHint(
                    (consonantHint?.isEmpty == false)
                        ? "灰色字母提示罗马字的首字母和后续辅音。请填写完整答案。"
                        : ""
                )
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
                Button(action: result.onContinue) {
                    HStack(spacing: 6) {
                        Text(result.continueLabel)
                        ShortcutHintBadge(keys: "Enter")
                    }
                }
                .buttonStyle(CurvePrimaryButtonStyle())
            } else {
                if !isLetterOrder {
                    Text(preview.isEmpty ? " " : preview)
                        .font(CurveTheme.japaneseFont(size: 16, weight: .medium))
                        .foregroundStyle(CurveTheme.accent)
                        .frame(minHeight: 22)

                    if let guide = nasalGuideText {
                        Text(guide)
                            .font(.system(size: 13))
                            .foregroundStyle(CurveTheme.muted)
                            .multilineTextAlignment(.center)
                    }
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
            if let hint = consonantHint, !hint.isEmpty {
                if !UserDefaults.standard.bool(forKey: consonantGuideSeenKey) {
                    showConsonantGuideBanner = true
                    UserDefaults.standard.set(true, forKey: consonantGuideSeenKey)
                }
            }
            #if os(macOS)
            if !answered && !busy {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                    focused = true
                }
            }
            #endif
        }
        .onChange(of: resetKey) { _, _ in
            input = ""
            onDraft?("")
            #if os(macOS)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                if !answered && !busy { focused = true }
            }
            #endif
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
        consonantHint: String? = nil,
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
        self.consonantHint = consonantHint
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
