package com.curvejp.app.core

import java.text.Normalizer
import kotlin.math.roundToLong

object RomajiConverter {
    enum class Script { HIRAGANA, KATAKANA }

    private val table = mapOf(
        "ltsu" to "っ", "xtsu" to "っ",
        "kya" to "きゃ", "kyi" to "きぃ", "kyu" to "きゅ", "kye" to "きぇ", "kyo" to "きょ",
        "gya" to "ぎゃ", "gyi" to "ぎぃ", "gyu" to "ぎゅ", "gye" to "ぎぇ", "gyo" to "ぎょ",
        "sha" to "しゃ", "shi" to "し", "shu" to "しゅ", "she" to "しぇ", "sho" to "しょ",
        "sya" to "しゃ", "syi" to "しぃ", "syu" to "しゅ", "sye" to "しぇ", "syo" to "しょ",
        "zya" to "じゃ", "zyi" to "じぃ", "zyu" to "じゅ", "zye" to "じぇ", "zyo" to "じょ",
        "jya" to "じゃ", "jyi" to "じぃ", "jyu" to "じゅ", "jye" to "じぇ", "jyo" to "じょ",
        "cha" to "ちゃ", "chi" to "ち", "chu" to "ちゅ", "che" to "ちぇ", "cho" to "ちょ",
        "tya" to "ちゃ", "tyi" to "ちぃ", "tyu" to "ちゅ", "tye" to "ちぇ", "tyo" to "ちょ",
        "cya" to "ちゃ", "cyi" to "ちぃ", "cyu" to "ちゅ", "cye" to "ちぇ", "cyo" to "ちょ",
        "dya" to "ぢゃ", "dyi" to "ぢぃ", "dyu" to "ぢゅ", "dye" to "ぢぇ", "dyo" to "ぢょ",
        "tsu" to "つ",
        "tha" to "てゃ", "thi" to "てぃ", "thu" to "てゅ", "the" to "てぇ", "tho" to "てょ",
        "dha" to "でゃ", "dhi" to "でぃ", "dhu" to "でゅ", "dhe" to "でぇ", "dho" to "でょ",
        "nya" to "にゃ", "nyi" to "にぃ", "nyu" to "にゅ", "nye" to "にぇ", "nyo" to "にょ",
        "hya" to "ひゃ", "hyi" to "ひぃ", "hyu" to "ひゅ", "hye" to "ひぇ", "hyo" to "ひょ",
        "bya" to "びゃ", "byi" to "びぃ", "byu" to "びゅ", "bye" to "びぇ", "byo" to "びょ",
        "pya" to "ぴゃ", "pyi" to "ぴぃ", "pyu" to "ぴゅ", "pye" to "ぴぇ", "pyo" to "ぴょ",
        "mya" to "みゃ", "myi" to "みぃ", "myu" to "みゅ", "mye" to "みぇ", "myo" to "みょ",
        "rya" to "りゃ", "ryi" to "りぃ", "ryu" to "りゅ", "rye" to "りぇ", "ryo" to "りょ",
        "xya" to "ゃ", "xyu" to "ゅ", "xyo" to "ょ", "xtu" to "っ", "xwa" to "ゎ", "xka" to "ヵ", "xke" to "ヶ",
        "lya" to "ゃ", "lyu" to "ゅ", "lyo" to "ょ", "ltu" to "っ", "lwa" to "ゎ", "lka" to "ヵ", "lke" to "ヶ",
        "wha" to "うぁ", "whi" to "うぃ", "whu" to "う", "whe" to "うぇ", "who" to "うぉ",
        "vya" to "ゔゃ", "vyu" to "ゔゅ", "vyo" to "ゔょ",
        "fya" to "ふゃ", "fyu" to "ふゅ", "fyo" to "ふょ",
        "ka" to "か", "ki" to "き", "ku" to "く", "ke" to "け", "ko" to "こ",
        "ga" to "が", "gi" to "ぎ", "gu" to "ぐ", "ge" to "げ", "go" to "ご",
        "sa" to "さ", "si" to "し", "su" to "す", "se" to "せ", "so" to "そ",
        "za" to "ざ", "zi" to "じ", "zu" to "ず", "ze" to "ぜ", "zo" to "ぞ",
        "ja" to "じゃ", "ji" to "じ", "ju" to "じゅ", "je" to "じぇ", "jo" to "じょ",
        "ta" to "た", "ti" to "ち", "tu" to "つ", "te" to "て", "to" to "と",
        "da" to "だ", "di" to "ぢ", "du" to "づ", "de" to "で", "do" to "ど",
        "na" to "な", "ni" to "に", "nu" to "ぬ", "ne" to "ね", "no" to "の",
        "ha" to "は", "hi" to "ひ", "hu" to "ふ", "he" to "へ", "ho" to "ほ",
        "fa" to "ふぁ", "fi" to "ふぃ", "fu" to "ふ", "fe" to "ふぇ", "fo" to "ふぉ",
        "ba" to "ば", "bi" to "び", "bu" to "ぶ", "be" to "べ", "bo" to "ぼ",
        "pa" to "ぱ", "pi" to "ぴ", "pu" to "ぷ", "pe" to "ぺ", "po" to "ぽ",
        "ma" to "ま", "mi" to "み", "mu" to "む", "me" to "め", "mo" to "も",
        "ya" to "や", "yu" to "ゆ", "yo" to "よ",
        "ra" to "ら", "ri" to "り", "ru" to "る", "re" to "れ", "ro" to "ろ",
        "wa" to "わ", "wi" to "うぃ", "we" to "うぇ", "wo" to "を",
        "va" to "ゔぁ", "vi" to "ゔぃ", "vu" to "ゔ", "ve" to "ゔぇ", "vo" to "ゔぉ",
        "xa" to "ぁ", "xi" to "ぃ", "xu" to "ぅ", "xe" to "ぇ", "xo" to "ぉ",
        "la" to "ぁ", "li" to "ぃ", "lu" to "ぅ", "le" to "ぇ", "lo" to "ぉ",
        "n'" to "ん",
        "a" to "あ", "i" to "い", "u" to "う", "e" to "え", "o" to "お",
        "-" to "ー",
    )

    private val doubleableConsonants = "bcdfghjklmpqrstvwxz".toSet()
    private val vowelsAndY = "aiueoy'".toSet()

    private val nasalApostropheRegex = Regex("(?<=[nN])[’‘＇]")

    fun normalizeNasalApostrophe(value: String): String = nasalApostropheRegex.replace(value, "'")

    fun preview(rawInput: String, script: Script = Script.HIRAGANA): String {
        if (rawInput.isEmpty()) return ""
        val input = normalizeNasalApostrophe(rawInput)
        val sb = StringBuilder()
        var i = 0
        while (i < input.length) {
            val ch = input[i]
            val lower = ch.lowercaseChar()
            if (!((lower in 'a'..'z') || lower == '\'' || lower == '-')) {
                sb.append(ch)
                i++
                continue
            }

            if (lower == 'n' && i + 1 < input.length && input[i + 1].lowercaseChar() == 'n') {
                sb.append(convertScript("ん", script))
                if (i + 2 < input.length && input[i + 2].lowercaseChar() in vowelsAndY) {
                    i += 1
                } else {
                    i += 2
                }
                continue
            }

            if (i + 1 < input.length) {
                val nextLower = input[i + 1].lowercaseChar()
                if (lower == nextLower && lower in doubleableConsonants) {
                    sb.append(convertScript("っ", script))
                    i++
                    continue
                }
                if (lower == 't' && nextLower == 'c' && i + 2 < input.length && input[i + 2].lowercaseChar() == 'h') {
                    sb.append(convertScript("っ", script))
                    i++
                    continue
                }
            }

            var matched = false
            val maxLen = minOf(4, input.length - i)
            for (len in maxLen downTo 1) {
                val slice = input.substring(i, i + len).lowercase()
                val kana = table[slice]
                if (kana != null) {
                    sb.append(convertScript(kana, script))
                    i += len
                    matched = true
                    break
                }
            }
            if (matched) continue

            if (lower == 'n') {
                if (i + 1 < input.length) {
                    val nextLower = input[i + 1].lowercaseChar()
                    if ((nextLower in 'a'..'z' && nextLower !in vowelsAndY && nextLower != 'n') ||
                        (nextLower !in 'a'..'z' && nextLower != '\'')
                    ) {
                        sb.append(convertScript("ん", script))
                        i++
                        continue
                    }
                    sb.append(ch)
                    i++
                    continue
                }
                sb.append(convertScript("ん", script))
                i++
                continue
            }

            sb.append(ch)
            i++
        }
        return sb.toString()
    }

    fun toHiragana(value: String): String {
        val sb = StringBuilder(value.length)
        for (c in value) {
            val code = c.code
            if (code in 0x30A1..0x30F6) sb.append((code - 0x60).toChar()) else sb.append(c)
        }
        return sb.toString()
    }

    fun convertScript(hiragana: String, script: Script): String {
        if (script != Script.KATAKANA) return hiragana
        val sb = StringBuilder(hiragana.length)
        for (c in hiragana) {
            val code = c.code
            if (code in 0x3041..0x3096) {
                sb.append((code + 0x60).toChar())
            } else {
                sb.append(c)
            }
        }
        return sb.toString()
    }
}

object NasalBoundaryHelper {
    private val boundaryRegex = Regex("(?<=[aeiouぁ-ゖァ-ヺー])(n{1,3})(?=[aiueo]|y[auo])")
    private val hasNRegex = Regex("[nｎ]", RegexOption.IGNORE_CASE)
    private val compactRegex = Regex("[\\s、。,.!?]+")

    private fun separatedN(run: String): String = if (run == "nnn") "n'n" else "n'"

    fun nasalGuide(value: String): String? {
        val input = value.lowercase()
        val match = boundaryRegex.find(input) ?: return null
        val start = match.range.last + 1
        if (start >= input.length) return null
        val nextLen = if (input[start] == 'y' && start + 2 <= input.length) 2 else 1
        val next = input.substring(start, start + nextLen)
        return separatedN(match.groupValues[1]) + next
    }

    fun nasalGuideMessage(value: String, script: RomajiConverter.Script = RomajiConverter.Script.HIRAGANA): String? {
        val split = nasalGuide(value) ?: return null
        val kana = RomajiConverter.preview(split, script)
        return "要输入「$kana」，可写 $split。"
    }

    fun nasalSpelling(raw: String, expected: String): String? {
        val input = Normalizer.normalize(raw, Normalizer.Form.NFKC).trim().lowercase()
        val target = RomajiConverter.toHiragana(Normalizer.normalize(expected, Normalizer.Form.NFKC))
        if (!target.contains("ん") || !input.contains("n")) return null
        val matches = boundaryRegex.findAll(input).toList()
        if (matches.isEmpty()) return null
        if (RomajiConverter.toHiragana(RomajiConverter.preview(input)) == target) return null

        val parts = mutableListOf<String>()
        var lastIdx = 0
        for (m in matches) {
            parts.add(input.substring(lastIdx, m.range.first))
            parts.add(m.groupValues[1])
            lastIdx = m.range.last + 1
        }
        parts.add(input.substring(lastIdx))

        var offset = RomajiConverter.toHiragana(RomajiConverter.preview(parts[0])).length
        var i = 1
        while (i < parts.size) {
            val usual = RomajiConverter.toHiragana(RomajiConverter.preview(parts[i] + parts[i + 1]))
            if (target.startsWith(usual, offset)) {
                offset += usual.length
                i += 2
                continue
            }
            parts[i] = separatedN(parts[i])
            val split = RomajiConverter.toHiragana(RomajiConverter.preview(parts[i] + parts[i + 1]))
            if (!target.startsWith(split, offset)) return null
            offset += split.length
            i += 2
        }
        val spelling = parts.joinToString("")
        return if (RomajiConverter.toHiragana(RomajiConverter.preview(spelling)) == target) spelling else null
    }

    fun nasalFeedback(raw: String?, readings: List<String>, feedback: String = ""): String {
        if (raw.isNullOrEmpty() || !hasNRegex.containsMatchIn(raw)) return feedback
        fun compact(v: String) = compactRegex.replace(Normalizer.normalize(v, Normalizer.Form.NFKC), "")
        val input = compact(raw)
        val usual = RomajiConverter.toHiragana(RomajiConverter.preview(input))
        if (readings.any { RomajiConverter.toHiragana(compact(it)) == usual }) return feedback
        for (reading in readings) {
            val spelling = nasalSpelling(input, compact(reading))
            if (spelling != null) {
                val note = "本题按「$reading」判对。原预览的假名与本题读音不符。用单引号分开「ん」，写作 $spelling。"
                if (feedback == "可读作「$reading」。") return note
                return note + feedback.removePrefix("答对了。")
            }
        }
        return feedback
    }
}

class ForegroundStudyClock(
    private val nowMs: () -> Long = { System.nanoTime() / 1_000_000L },
) {
    private var startedMs: Long? = null
    private var completedMs: Long = 0L

    fun setActive(active: Boolean) {
        if (active && startedMs == null) {
            startedMs = nowMs()
        } else if (!active && startedMs != null) {
            completedMs += (nowMs() - startedMs!!).coerceAtLeast(0L)
            startedMs = null
        }
    }

    fun reset(active: Boolean = false) {
        completedMs = 0L
        startedMs = if (active) nowMs() else null
    }

    fun elapsedMs(): Long {
        val running = startedMs?.let { (nowMs() - it).coerceAtLeast(0L) } ?: 0L
        return (completedMs + running).coerceIn(0L, 86_400_000L)
    }
}

data class ParsedQuestionPrompt(
    val hero: String? = null,
    val heroKind: String? = null, // "word" | "sentence"
    val focusChar: String? = null,
    val instruction: String,
    val support: String? = null,
)

object QuestionPromptParser {
    private val jaScriptRegex = Regex("[\\u3040-\\u30ff々ー]")
    private val wordReading1 = Regex("^「([^」]+)」的假名读音是什么[？?]$")
    private val wordReading2 = Regex("^写出「([^」]+)」的假名读音[。.]?$")
    private val kanjiInWord = Regex("^「([^」]+)」中的「([^」]+)」(?:读什么|怎么读)[？?]")
    private val contextReading = Regex("^「([^」]+)」中这一词怎么读[？?]请写出「([^」]+)」的假名[。.]?$")
    private val meaningChoice = Regex("^「([^」]+)」(?:是什么意思|表示什么)[？?]$")

    fun hasJapaneseScript(text: String): Boolean = jaScriptRegex.containsMatchIn(text)

    fun parse(prompt: String): ParsedQuestionPrompt {
        val lines = prompt.split("\n").map { it.trim() }.filter { it.isNotEmpty() }
        val first = lines.firstOrNull().orEmpty()
        val rest = lines.drop(1).joinToString("\n").ifEmpty { null }

        val wordReading = wordReading1.find(first) ?: wordReading2.find(first)
        if (wordReading != null) {
            return ParsedQuestionPrompt(hero = wordReading.groupValues[1], heroKind = "word", instruction = "键入假名读音", support = rest)
        }
        val kanji = kanjiInWord.find(first)
        if (kanji != null) {
            return ParsedQuestionPrompt(
                hero = kanji.groupValues[1],
                heroKind = "word",
                focusChar = kanji.groupValues[2],
                instruction = "只填写「${kanji.groupValues[2]}」在本词中的假名读音",
                support = rest,
            )
        }
        val ctx = contextReading.find(first)
        if (ctx != null) {
            return ParsedQuestionPrompt(
                hero = ctx.groupValues[1],
                heroKind = "sentence",
                focusChar = ctx.groupValues[2],
                instruction = "写出「${ctx.groupValues[2]}」在这句话中的假名读音",
                support = rest,
            )
        }
        val meaning = meaningChoice.find(first)
        if (meaning != null) {
            return ParsedQuestionPrompt(hero = meaning.groupValues[1], heroKind = "word", instruction = "选择对应的意思", support = rest)
        }
        if (lines.size == 3 && lines[0].startsWith("根据译文") && (hasJapaneseScript(lines[2]) || lines[2].contains("＿＿"))) {
            return ParsedQuestionPrompt(
                hero = lines[2],
                heroKind = "sentence",
                instruction = lines[0].trimEnd('。', '.'),
                support = lines[1],
            )
        }
        if (lines.size in 2..3) {
            val jaIdx = lines.indices.drop(1).firstOrNull { hasJapaneseScript(lines[it]) }
            if (jaIdx != null) {
                val supportLines = lines.filterIndexed { i, _ -> i != 0 && i != jaIdx }
                return ParsedQuestionPrompt(
                    hero = lines[jaIdx],
                    heroKind = if (lines[jaIdx].length > 10) "sentence" else "word",
                    instruction = first,
                    support = supportLines.joinToString("\n").ifEmpty { null },
                )
            }
        }
        return ParsedQuestionPrompt(instruction = prompt)
    }
}

object KanaTypingHelper {
    private val inputKeys = mapOf(
        "じ" to "ji",
        "ジ" to "ji",
        "ぢ" to "di",
        "ヂ" to "di",
        "ず" to "zu",
        "ズ" to "zu",
        "づ" to "du",
        "ヅ" to "du",
        "を" to "wo",
        "ヲ" to "wo",
    )

    fun inputKey(kana: String?): String? = if (kana != null) inputKeys[kana] else null
}

data class AnswerDiffSegment(
    val prefix: String,
    val difference: String,
    val suffix: String,
) {
    companion object {
        fun compute(value: String, comparedWith: String): AnswerDiffSegment {
            var first = 0
            while (first < value.length && first < comparedWith.length && value[first] == comparedWith[first]) {
                first++
            }
            var last = value.length
            var otherEnd = comparedWith.length
            while (last > first && otherEnd > first && value[last - 1] == comparedWith[otherEnd - 1]) {
                last--
                otherEnd--
            }
            return AnswerDiffSegment(
                prefix = value.substring(0, first),
                difference = if (last > first) value.substring(first, last) else "",
                suffix = value.substring(last),
            )
        }
    }
}
