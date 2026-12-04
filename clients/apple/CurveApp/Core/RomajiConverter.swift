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
        let chars = Array(input)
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
