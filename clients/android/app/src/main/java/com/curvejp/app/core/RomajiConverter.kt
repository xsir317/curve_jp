package com.curvejp.app.core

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

    fun preview(input: String, script: Script = Script.HIRAGANA): String {
        if (input.isEmpty()) return ""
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
