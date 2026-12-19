import Foundation

/// Typing key hint for homophonic kana (matching src/domain/kana-typing.ts).
enum KanaTypingHelper {
    private static let typingKeys: [String: String] = [
        "じ": "ji", "ジ": "ji",
        "ぢ": "di", "ヂ": "di",
        "ず": "zu", "ズ": "zu",
        "づ": "du", "ヅ": "du",
        "を": "wo", "ヲ": "wo",
    ]

    static func inputKey(for form: String?) -> String? {
        guard let form else { return nil }
        return typingKeys[form]
    }
}

/// Live romaji-to-kana preview converter aligned with src/domain/japanese-input.ts.
/// - Trailing 'n' or 'nn' previews immediately as ん/ン (e.g., "nin" and "ninn" -> "にん").
/// - Continuing with a vowel re-parses the full string so "nina" -> "にな" and "annai" -> "あんない".
/// - The client still submits raw text to the Curve server, which performs authoritative grading.
enum RomajiConverter {
    enum Script {
        case hiragana
        case katakana
    }

    private static let table: [String: String] = [
        // 4-char & 3-char combinations
        "ltsu": "っ", "xtsu": "っ",
        "kya": "きゃ", "kyi": "きぃ", "kyu": "きゅ", "kye": "きぇ", "kyo": "きょ",
        "gya": "ぎゃ", "gyi": "ぎぃ", "gyu": "ぎゅ", "gye": "ぎぇ", "gyo": "ぎょ",
        "sha": "しゃ", "shi": "し", "shu": "しゅ", "she": "しぇ", "sho": "しょ",
        "sya": "しゃ", "syi": "しぃ", "syu": "しゅ", "sye": "しぇ", "syo": "しょ",
        "zya": "じゃ", "zyi": "じぃ", "zyu": "じゅ", "zye": "じぇ", "zyo": "じょ",
        "jya": "じゃ", "jyi": "じぃ", "jyu": "じゅ", "jye": "じぇ", "jyo": "じょ",
        "cha": "ちゃ", "chi": "ち", "chu": "ちゅ", "che": "ちぇ", "cho": "ちょ",
        "tya": "ちゃ", "tyi": "ちぃ", "tyu": "ちゅ", "tye": "ちぇ", "tyo": "ちょ",
        "cya": "ちゃ", "cyi": "ちぃ", "cyu": "ちゅ", "cye": "ちぇ", "cyo": "ちょ",
        "dya": "ぢゃ", "dyi": "ぢぃ", "dyu": "ぢゅ", "dye": "ぢぇ", "dyo": "ぢょ",
        "tsu": "つ",
        "tha": "てゃ", "thi": "てぃ", "thu": "てゅ", "the": "てぇ", "tho": "てょ",
        "dha": "でゃ", "dhi": "でぃ", "dhu": "でゅ", "dhe": "でぇ", "dho": "でょ",
        "nya": "にゃ", "nyi": "にぃ", "nyu": "にゅ", "nye": "にぇ", "nyo": "にょ",
        "hya": "ひゃ", "hyi": "ひぃ", "hyu": "ひゅ", "hye": "ひぇ", "hyo": "ひょ",
        "bya": "びゃ", "byi": "びぃ", "byu": "びゅ", "bye": "びぇ", "byo": "びょ",
        "pya": "ぴゃ", "pyi": "ぴぃ", "pyu": "ぴゅ", "pye": "ぴぇ", "pyo": "ぴょ",
        "mya": "みゃ", "myi": "みぃ", "myu": "みゅ", "mye": "みぇ", "myo": "みょ",
        "rya": "りゃ", "ryi": "りぃ", "ryu": "りゅ", "rye": "りぇ", "ryo": "りょ",
        "xya": "ゃ", "xyu": "ゅ", "xyo": "ょ", "xtu": "っ", "xwa": "ゎ", "xka": "ヵ", "xke": "ヶ",
        "lya": "ゃ", "lyu": "ゅ", "lyo": "ょ", "ltu": "っ", "lwa": "ゎ", "lka": "ヵ", "lke": "ヶ",
        "wha": "うぁ", "whi": "うぃ", "whu": "う", "whe": "うぇ", "who": "うぉ",
        "vya": "ゔゃ", "vyu": "ゔゅ", "vyo": "ゔょ",
        "fya": "ふゃ", "fyu": "ふゅ", "fyo": "ふょ",
        // 2-char combinations
        "ka": "か", "ki": "き", "ku": "く", "ke": "け", "ko": "こ",
        "ga": "が", "gi": "ぎ", "gu": "ぐ", "ge": "げ", "go": "ご",
        "sa": "さ", "si": "し", "su": "す", "se": "せ", "so": "そ",
        "za": "ざ", "zi": "じ", "zu": "ず", "ze": "ぜ", "zo": "ぞ",
        "ja": "じゃ", "ji": "じ", "ju": "じゅ", "je": "じぇ", "jo": "じょ",
        "ta": "た", "ti": "ち", "tu": "つ", "te": "て", "to": "と",
        "da": "だ", "di": "ぢ", "du": "づ", "de": "で", "do": "ど",
        "na": "な", "ni": "に", "nu": "ぬ", "ne": "ね", "no": "の",
        "ha": "は", "hi": "ひ", "hu": "ふ", "he": "へ", "ho": "ほ",
        "fa": "ふぁ", "fi": "ふぃ", "fu": "ふ", "fe": "ふぇ", "fo": "ふぉ",
        "ba": "ば", "bi": "び", "bu": "ぶ", "be": "べ", "bo": "ぼ",
        "pa": "ぱ", "pi": "ぴ", "pu": "ぷ", "pe": "ぺ", "po": "ぽ",
        "ma": "ま", "mi": "み", "mu": "む", "me": "め", "mo": "も",
        "ya": "や", "yu": "ゆ", "yo": "よ",
        "ra": "ら", "ri": "り", "ru": "る", "re": "れ", "ro": "ろ",
        "wa": "わ", "wi": "うぃ", "we": "うぇ", "wo": "を",
        "va": "ゔぁ", "vi": "ゔぃ", "vu": "ゔ", "ve": "ゔぇ", "vo": "ゔぉ",
        "xa": "ぁ", "xi": "ぃ", "xu": "ぅ", "xe": "ぇ", "xo": "ぉ",
        "la": "ぁ", "li": "ぃ", "lu": "ぅ", "le": "ぇ", "lo": "ぉ",
        "n'": "ん",
        // 1-char vowels & punctuation
        "a": "あ", "i": "い", "u": "う", "e": "え", "o": "お",
        "-": "ー",
    ]

    private static let doubleableConsonants: Set<Character> = Set("bcdfghjklmpqrstvwxz")
    private static let vowelsAndY: Set<Character> = Set("aiueoy'")

    static func preview(_ input: String, script: Script = .hiragana) -> String {
        guard !input.isEmpty else { return "" }
        // Normalize mobile curly/full-width apostrophes after n to ASCII '
        let normalized = normalizeNasalApostrophe(input)
        let chars = Array(normalized)
        var result = ""
        var i = 0

        while i < chars.count {
            let ch = chars[i]
            let lower = Character(ch.lowercased())

            // Pass through non-ASCII-romaji characters untouched
            if !(lower.isASCII && (lower.isLetter || lower == "'" || lower == "-")) {
                result.append(ch)
                i += 1
                continue
            }

            // Handle 'nn': if followed by a vowel or 'y' (e.g. konnichiwa, annai), consume only first 'n' -> ん
            if lower == "n" && i + 1 < chars.count && Character(chars[i + 1].lowercased()) == "n" {
                result.append(convertScript("ん", to: script))
                if i + 2 < chars.count {
                    let after = Character(chars[i + 2].lowercased())
                    if vowelsAndY.contains(after) {
                        i += 1
                    } else {
                        i += 2
                    }
                } else {
                    i += 2
                }
                continue
            }

            // Handle doubled consonant -> っ (e.g., kk, tt, ss, pp, cc, tch)
            if i + 1 < chars.count {
                let nextLower = Character(chars[i + 1].lowercased())
                if lower == nextLower && doubleableConsonants.contains(lower) {
                    result.append(convertScript("っ", to: script))
                    i += 1
                    continue
                }
                if lower == "t" && nextLower == "c" && i + 2 < chars.count && Character(chars[i + 2].lowercased()) == "h" {
                    result.append(convertScript("っ", to: script))
                    i += 1
                    continue
                }
            }

            // Try longest match (4 down to 1)
            var matched = false
            for length in stride(from: min(4, chars.count - i), through: 1, by: -1) {
                let slice = String(chars[i..<(i + length)]).lowercased()
                if let kana = table[slice] {
                    result.append(convertScript(kana, to: script))
                    i += length
                    matched = true
                    break
                }
            }
            if matched { continue }

            // Handle single 'n':
            // - followed by non-vowel/non-y consonant -> ん
            // - at end of romaji run or end of input -> immediately preview as ん (aligned with wanakana + client-guide)
            if lower == "n" {
                if i + 1 >= chars.count {
                    result.append(convertScript("ん", to: script))
                    i += 1
                    continue
                }
                let nextLower = Character(chars[i + 1].lowercased())
                if !vowelsAndY.contains(nextLower) && nextLower != "n" {
                    result.append(convertScript("ん", to: script))
                    i += 1
                    continue
                }
                result.append(ch)
                i += 1
                continue
            }

            result.append(ch)
            i += 1
        }
        return result
    }

    static func normalizeNasalApostrophe(_ value: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: "(?<=[nN])[’‘＇]") else { return value }
        let range = NSRange(value.startIndex..<value.endIndex, in: value)
        return regex.stringByReplacingMatches(in: value, options: [], range: range, withTemplate: "'")
    }

    static func toHiragana(_ value: String) -> String {
        var scalars = String.UnicodeScalarView()
        for scalar in value.unicodeScalars {
            if scalar.value >= 0x30A1 && scalar.value <= 0x30F6,
               let hira = UnicodeScalar(scalar.value - 0x60) {
                scalars.append(hira)
            } else {
                scalars.append(scalar)
            }
        }
        return String(scalars)
    }

    static func convertScript(_ hiragana: String, to script: Script) -> String {
        guard script == .katakana else { return hiragana }
        var scalars = String.UnicodeScalarView()
        for scalar in hiragana.unicodeScalars {
            if scalar.value >= 0x3041 && scalar.value <= 0x3096,
               let katakana = UnicodeScalar(scalar.value + 0x60) {
                scalars.append(katakana)
            } else {
                scalars.append(scalar)
            }
        }
        return String(scalars)
    }
}

/// Exact port of src/domain/japanese-input.ts nasal boundary guidance & feedback.
enum NasalBoundaryHelper {
    private static let boundaryRegex = try! NSRegularExpression(
        pattern: "(?<=[aeiouぁ-ゖァ-ヺー])(n{1,3})(?=[aiueo]|y[auo])",
        options: []
    )
    private static let hasNRegex = try! NSRegularExpression(pattern: "[nｎ]", options: [.caseInsensitive])
    private static let compactRegex = try! NSRegularExpression(pattern: "[\\s、。,.!?]+", options: [])

    private static func separatedN(_ run: String) -> String {
        run == "nnn" ? "n'n" : "n'"
    }

    static func nasalGuide(_ value: String) -> String? {
        let input = value.lowercased()
        let ns = input as NSString
        let range = NSRange(location: 0, length: ns.length)
        guard let match = boundaryRegex.firstMatch(in: input, options: [], range: range) else { return nil }
        let run = ns.substring(with: match.range(at: 1))
        let start = match.range.location + match.range.length
        guard start < ns.length else { return nil }
        let firstChar = ns.substring(with: NSRange(location: start, length: 1))
        let nextLen = (firstChar == "y" && start + 2 <= ns.length) ? 2 : 1
        let next = ns.substring(with: NSRange(location: start, length: nextLen))
        return separatedN(run) + next
    }

    static func nasalGuideMessage(_ value: String, script: RomajiConverter.Script = .hiragana) -> String? {
        guard let split = nasalGuide(value) else { return nil }
        let kana = RomajiConverter.preview(split, script: script)
        return "要输入「\(kana)」，可写 \(split)。"
    }

    static func nasalSpelling(raw: String, expected: String) -> String? {
        let input = raw.precomposedStringWithCompatibilityMapping
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        let target = RomajiConverter.toHiragana(expected.precomposedStringWithCompatibilityMapping)
        guard target.contains("ん"), input.contains("n") else { return nil }

        let ns = input as NSString
        let matches = boundaryRegex.matches(in: input, options: [], range: NSRange(location: 0, length: ns.length))
        guard !matches.isEmpty else { return nil }

        let usualFull = RomajiConverter.toHiragana(RomajiConverter.preview(input, script: .hiragana))
        if usualFull == target { return nil }

        var parts: [String] = []
        var lastLoc = 0
        for m in matches {
            parts.append(ns.substring(with: NSRange(location: lastLoc, length: m.range.location - lastLoc)))
            parts.append(ns.substring(with: m.range(at: 1)))
            lastLoc = m.range.location + m.range.length
        }
        parts.append(ns.substring(from: lastLoc))

        var offset = RomajiConverter.toHiragana(RomajiConverter.preview(parts[0], script: .hiragana)).count
        let targetChars = Array(target)

        func startsWith(_ prefix: String, at index: Int) -> Bool {
            let pChars = Array(prefix)
            guard index + pChars.count <= targetChars.count else { return false }
            for k in 0..<pChars.count {
                if targetChars[index + k] != pChars[k] { return false }
            }
            return true
        }

        var i = 1
        while i < parts.count {
            let usual = RomajiConverter.toHiragana(RomajiConverter.preview(parts[i] + parts[i + 1], script: .hiragana))
            if startsWith(usual, at: offset) {
                offset += usual.count
                i += 2
                continue
            }
            parts[i] = separatedN(parts[i])
            let split = RomajiConverter.toHiragana(RomajiConverter.preview(parts[i] + parts[i + 1], script: .hiragana))
            if !startsWith(split, at: offset) { return nil }
            offset += split.count
            i += 2
        }

        let spelling = parts.joined()
        return RomajiConverter.toHiragana(RomajiConverter.preview(spelling, script: .hiragana)) == target ? spelling : nil
    }

    static func nasalFeedback(raw: String?, readings: [String], feedback: String = "") -> String {
        guard let raw, !raw.isEmpty else { return feedback }
        let rawNS = raw as NSString
        guard hasNRegex.firstMatch(in: raw, options: [], range: NSRange(location: 0, length: rawNS.length)) != nil else {
            return feedback
        }
        func compact(_ value: String) -> String {
            let nfkc = value.precomposedStringWithCompatibilityMapping
            let r = NSRange(nfkc.startIndex..<nfkc.endIndex, in: nfkc)
            return compactRegex.stringByReplacingMatches(in: nfkc, options: [], range: r, withTemplate: "")
        }
        let input = compact(raw)
        let usual = RomajiConverter.toHiragana(RomajiConverter.preview(input, script: .hiragana))
        if readings.contains(where: { RomajiConverter.toHiragana(compact($0)) == usual }) {
            return feedback
        }
        for reading in readings {
            if let spelling = nasalSpelling(raw: input, expected: compact(reading)) {
                let note = "本题按「\(reading)」判对。原预览的假名与本题读音不符。用单引号分开「ん」，写作 \(spelling)。"
                if feedback == "可读作「\(reading)」。" { return note }
                let trimmedFeedback = feedback.hasPrefix("答对了。") ? String(feedback.dropFirst("答对了。".count)) : feedback
                return note + trimmedFeedback
            }
        }
        return feedback
    }
}

/// Monotonic foreground study timer aligned with src/web/foreground-study-clock.ts.
/// Accumulates only while the step is visible, active in foreground, and not blocked.
final class ForegroundStudyClock {
    static let maxDurationMs = 86_400_000
    private let nowMs: () -> Double
    private var startedMs: Double?
    private var completedMs: Double = 0

    init(nowMs: @escaping () -> Double = { ProcessInfo.processInfo.systemUptime * 1000.0 }) {
        self.nowMs = nowMs
    }

    func setActive(_ active: Bool) {
        if active && startedMs == nil {
            startedMs = nowMs()
        } else if !active, let start = startedMs {
            completedMs += max(0, nowMs() - start)
            startedMs = nil
        }
    }

    func reset(active: Bool = false) {
        completedMs = 0
        startedMs = active ? nowMs() : nil
    }

    func elapsedMs() -> Int {
        let running = startedMs.map { max(0, nowMs() - $0) } ?? 0
        let total = Int((completedMs + running).rounded())
        return max(0, min(Self.maxDurationMs, total))
    }
}

/// Parses structured formal-course question prompts into five-level hierarchy elements (src/web/question-prompt.ts).
struct ParsedQuestionPrompt: Equatable {
    enum HeroKind: Equatable {
        case word
        case sentence
    }
    let hero: String?
    let heroKind: HeroKind?
    let focusChar: String?
    let instruction: String
    let support: String?
}

enum QuestionPromptParser {
    private static let jaScriptRegex = try! NSRegularExpression(pattern: "[\\u3040-\\u30ff々ー]", options: [])
    private static let wordReading1 = try! NSRegularExpression(pattern: "^「([^」]+)」的假名读音是什么[？?]$", options: [])
    private static let wordReading2 = try! NSRegularExpression(pattern: "^写出「([^」]+)」的假名读音[。.]?$", options: [])
    private static let kanjiInWord = try! NSRegularExpression(pattern: "^「([^」]+)」中的「([^」]+)」(?:读什么|怎么读)[？?]", options: [])
    private static let contextReading = try! NSRegularExpression(pattern: "^「([^」]+)」中这一词怎么读[？?]请写出「([^」]+)」的假名[。.]?$", options: [])
    private static let meaningChoice = try! NSRegularExpression(pattern: "^「([^」]+)」(?:是什么意思|表示什么)[？?]$", options: [])

    static func hasJapaneseScript(_ text: String) -> Bool {
        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        return jaScriptRegex.firstMatch(in: text, options: [], range: range) != nil
    }

    static func parse(_ prompt: String) -> ParsedQuestionPrompt {
        let lines = prompt
            .components(separatedBy: "\n")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        let first = lines.first ?? ""
        let restLines = Array(lines.dropFirst())
        let rest = restLines.isEmpty ? nil : restLines.joined(separator: "\n")

        func captures(_ regex: NSRegularExpression, in str: String) -> [String]? {
            let ns = str as NSString
            guard let m = regex.firstMatch(in: str, options: [], range: NSRange(location: 0, length: ns.length)) else {
                return nil
            }
            return (1..<m.numberOfRanges).map { idx in
                let r = m.range(at: idx)
                return r.location == NSNotFound ? "" : ns.substring(with: r)
            }
        }

        if let caps = captures(wordReading1, in: first) ?? captures(wordReading2, in: first), let word = caps.first {
            return ParsedQuestionPrompt(hero: word, heroKind: .word, focusChar: nil, instruction: "键入假名读音", support: rest)
        }

        if let caps = captures(kanjiInWord, in: first), caps.count >= 2 {
            return ParsedQuestionPrompt(
                hero: caps[0],
                heroKind: .word,
                focusChar: caps[1],
                instruction: "只填写「\(caps[1])」在本词中的假名读音",
                support: rest
            )
        }

        if let caps = captures(contextReading, in: first), caps.count >= 2 {
            return ParsedQuestionPrompt(
                hero: caps[0],
                heroKind: .sentence,
                focusChar: caps[1],
                instruction: "写出「\(caps[1])」在这句话中的假名读音",
                support: rest
            )
        }

        if let caps = captures(meaningChoice, in: first), let word = caps.first {
            return ParsedQuestionPrompt(hero: word, heroKind: .word, focusChar: nil, instruction: "选择对应的意思", support: rest)
        }

        if lines.count == 3 && lines[0].hasPrefix("根据译文") && (hasJapaneseScript(lines[2]) || lines[2].contains("＿＿")) {
            let inst = lines[0].hasSuffix("。") || lines[0].hasSuffix(".") ? String(lines[0].dropLast()) : lines[0]
            return ParsedQuestionPrompt(hero: lines[2], heroKind: .sentence, focusChar: nil, instruction: inst, support: lines[1])
        }

        if lines.count >= 2 && lines.count <= 3 {
            if let jaIdx = lines.indices.dropFirst().first(where: { hasJapaneseScript(lines[$0]) }) {
                let supportLines = lines.enumerated().compactMap { ($0.offset != 0 && $0.offset != jaIdx) ? $0.element : nil }
                return ParsedQuestionPrompt(
                    hero: lines[jaIdx],
                    heroKind: lines[jaIdx].count > 10 ? .sentence : .word,
                    focusChar: nil,
                    instruction: first,
                    support: supportLines.isEmpty ? nil : supportLines.joined(separator: "\n")
                )
            }
        }

        return ParsedQuestionPrompt(hero: nil, heroKind: nil, focusChar: nil, instruction: prompt, support: nil)
    }
}

/// Computes the differing middle slice between two answers for concise visual highlighting.
struct AnswerDiffSegment: Equatable {
    let prefix: String
    let difference: String
    let suffix: String

    static func compute(value: String, comparedWith other: String) -> AnswerDiffSegment {
        let letters = Array(value)
        let otherLetters = Array(other)

        var firstDiff = 0
        while firstDiff < letters.count && firstDiff < otherLetters.count && letters[firstDiff] == otherLetters[firstDiff] {
            firstDiff += 1
        }

        var lastDiff = letters.count
        var otherEnd = otherLetters.count
        while lastDiff > firstDiff && otherEnd > firstDiff && letters[lastDiff - 1] == otherLetters[otherEnd - 1] {
            lastDiff -= 1
            otherEnd -= 1
        }

        return AnswerDiffSegment(
            prefix: String(letters[0..<firstDiff]),
            difference: lastDiff > firstDiff ? String(letters[firstDiff..<lastDiff]) : "",
            suffix: String(letters[lastDiff..<letters.count])
        )
    }
}
