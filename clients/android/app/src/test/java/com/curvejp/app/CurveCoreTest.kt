package com.curvejp.app

import com.curvejp.app.core.AnswerDiffSegment
import com.curvejp.app.core.CourseStudyState
import com.curvejp.app.core.CurveAPIClient
import com.curvejp.app.core.ForegroundStudyClock
import com.curvejp.app.core.KanaChart
import com.curvejp.app.core.KanaStudyResult
import com.curvejp.app.core.KanaStudyState
import com.curvejp.app.core.KanaTypingHelper
import com.curvejp.app.core.LearningOverview
import com.curvejp.app.core.LearningStartingLevel
import com.curvejp.app.core.MediaRecommendation
import com.curvejp.app.core.NasalBoundaryHelper
import com.curvejp.app.core.Profile
import com.curvejp.app.core.QuestionPromptParser
import com.curvejp.app.core.RomajiConverter
import com.curvejp.app.core.ServerEnvironment
import com.curvejp.app.core.SessionResponse
import com.curvejp.app.core.StarterReviewState
import com.curvejp.app.core.StarterStep
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

class CurveCoreTest {
    @Test
    fun romajiToHiraganaPreview() {
        assertEquals("あ", RomajiConverter.preview("a"))
        assertEquals("か", RomajiConverter.preview("ka"))
        assertEquals("さかな", RomajiConverter.preview("sakana"))
        assertEquals("きって", RomajiConverter.preview("kitte"))
        assertEquals("ぁ", RomajiConverter.preview("xa"))
        assertEquals("ゃ", RomajiConverter.preview("xya"))
        assertEquals("っ", RomajiConverter.preview("xtu"))
        assertEquals("っ", RomajiConverter.preview("ltu"))
        assertEquals("こんにちわ", RomajiConverter.preview("konnichiwa"))
        assertEquals("あんない", RomajiConverter.preview("annai"))
        assertEquals("にん", RomajiConverter.preview("nin"))
        assertEquals("にん", RomajiConverter.preview("ninn"))
        assertEquals("にな", RomajiConverter.preview("nina"))
        assertEquals("かん", RomajiConverter.preview("kan"))
        assertEquals("かん", RomajiConverter.preview("kan'"))
        assertEquals("ji", KanaTypingHelper.inputKey("じ"))
        assertEquals("di", KanaTypingHelper.inputKey("ぢ"))
        assertEquals("zu", KanaTypingHelper.inputKey("ず"))
        assertEquals("du", KanaTypingHelper.inputKey("づ"))
        assertEquals("wo", KanaTypingHelper.inputKey("を"))
        assertNull(KanaTypingHelper.inputKey("あ"))
    }

    @Test
    fun decodeN4AndN3CourseStudyStateJSON() {
        val json = Json { ignoreUnknownKeys = true }
        val raw = """
            {
              "phase": "active",
              "day": "2026-04-20",
              "due": 2,
              "newStudy": { "remaining": 15, "nextLessonSize": 4 },
              "modules": [
                {
                  "id": "m1",
                  "title": "模块一",
                  "lessons": [
                    { "id": "m1-l1", "title": "第一课", "status": "done" },
                    { "id": "m1-l2", "title": "第二课", "status": "ready" }
                  ]
                }
              ],
              "session": {
                "id": "sess-1",
                "mode": "lesson",
                "lessonId": "m1-l2",
                "title": "第二课",
                "cursor": 0,
                "total": 4,
                "step": {
                  "id": "step-1",
                  "kind": "card",
                  "card": {
                    "kind": "vocabulary",
                    "id": "v1",
                    "title": "案内",
                    "reading": "あんない",
                    "importance": "high",
                    "zhTrap": "日语的「案内」指引导、带路，不是中文的案件。",
                    "explanation": "引导、介绍。",
                    "examples": []
                  }
                }
              }
            }
        """.trimIndent()
        val decoded = json.decodeFromString<CourseStudyState>(raw)
        assertEquals("active", decoded.phase)
        assertEquals(2, decoded.due)
        assertEquals(15, decoded.newStudy?.remaining)
        assertEquals(1, decoded.modules.size)
        assertEquals("high", decoded.session?.step?.card?.importance)
        assertEquals(0, decoded.session?.step?.card?.examples?.size)
        assertNotNull(decoded.session?.step?.card?.zhTrap)

        val locked = json.decodeFromString<CourseStudyState>("""{"phase":"locked","modules":[],"due":0}""")
        assertEquals("locked", locked.phase)
        assertNull(locked.day)
        assertEquals(0, locked.due)
        assertTrue(locked.modules.isEmpty())
    }

    @Test
    fun decodeN2N1ElectivesFormalReviewAndStartingLevel() {
        val json = Json { ignoreUnknownKeys = true }
        val profile = json.decodeFromString<Profile>(
            """
            {
              "goals": ["jlpt"],
              "minutes": 20,
              "domains": [],
              "showLearningActivity": false,
              "includeAdvancedElectives": true,
              "startingLevel": "N4",
              "formalStartingLevel": "N1"
            }
            """.trimIndent(),
        )
        assertEquals(LearningStartingLevel.N1, profile.effectiveStartingLevel)
        assertEquals(true, profile.includeAdvancedElectives)
        assertTrue(LearningStartingLevel.startsAtOrAbove(LearningStartingLevel.N1, LearningStartingLevel.N4))
        assertFalse(LearningStartingLevel.startsAtOrAbove(LearningStartingLevel.N5, LearningStartingLevel.N4))

        val review = json.decodeFromString<CourseStudyState>(
            """
            {
              "phase": "active",
              "modules": [
                {
                  "id": "n2-el",
                  "title": "选修词汇",
                  "elective": true,
                  "lessons": [{ "id": "n2-el-1", "title": "选修第 1 课（选修）", "status": "ready" }]
                }
              ],
              "due": 5,
              "outstandingDue": 12,
              "lowImportanceDue": 3,
              "extraReviewAvailable": true,
              "newStudy": { "remaining": 10, "nextLessonSize": 0, "timeAvailable": false, "continuing": true },
              "session": {
                "id": "s-review-1",
                "mode": "review",
                "title": "今日复习",
                "cursor": 1,
                "total": 5,
                "step": {
                  "id": "st-2",
                  "kind": "question",
                  "question": {
                    "id": "q-1",
                    "kind": "text",
                    "level": "N2",
                    "hint": "按顺序输入四个字母",
                    "inputFormat": "letter-order",
                    "prompt": "请排序"
                  }
                }
              }
            }
            """.trimIndent(),
        )
        assertEquals(12, review.outstandingDue)
        assertEquals(3, review.lowImportanceDue)
        assertEquals(true, review.extraReviewAvailable)
        assertEquals(true, review.modules.first().elective)
        assertEquals(false, review.newStudy?.timeAvailable)
        assertEquals(true, review.newStudy?.continuing)
        assertEquals("N2", review.session?.step?.question?.level)
        assertEquals("letter-order", review.session?.step?.question?.inputFormat)

        val work = MediaRecommendation(
            id = "w1",
            titleZh = "日常",
            titleJa = "日常",
            format = "series",
            medium = "animation",
            tags = listOf("日常"),
            listeningDifficulty = "easy",
            description = "测试",
        )
        assertEquals("动漫", work.categoryLabel)
        assertTrue(work.matches("anime", setOf("日常"), "easy"))
        assertFalse(work.matches("drama", emptySet(), "all"))
    }

    @Test
    fun nasalBoundaryGuidanceAndFeedback() {
        assertEquals("まんいち", RomajiConverter.preview("man’ichi"))
        assertEquals("まんいち", RomajiConverter.preview("man‘ichi"))
        assertEquals("まんいち", RomajiConverter.preview("man＇ichi"))
        assertEquals("n'i", NasalBoundaryHelper.nasalGuide("manichi"))
        assertEquals("n'yo", NasalBoundaryHelper.nasalGuide("kinyou"))
        assertNull(NasalBoundaryHelper.nasalGuide("man'ichi"))
        assertEquals("要输入「んい」，可写 n'i。", NasalBoundaryHelper.nasalGuideMessage("manichi"))

        assertEquals("man'ichi", NasalBoundaryHelper.nasalSpelling("manichi", "まんいち"))
        assertEquals("man'ichi", NasalBoundaryHelper.nasalSpelling("mannichi", "まんいち"))
        assertNull(NasalBoundaryHelper.nasalSpelling("annai", "あんない"))

        val note = NasalBoundaryHelper.nasalFeedback("manichi", listOf("まんいち"), "答对了。")
        assertTrue(note.contains("本题按「まんいち」判对"))
        assertTrue(note.contains("man'ichi"))
        assertFalse(note.contains("答对了"))
    }

    @Test
    fun foregroundClockAndPromptParserAndSupplements() {
        var now = 1000L
        val clock = ForegroundStudyClock { now }
        assertEquals(0L, clock.elapsedMs())
        clock.setActive(true)
        now = 2500L
        assertEquals(1500L, clock.elapsedMs())
        clock.setActive(false)
        now = 10000L
        assertEquals(1500L, clock.elapsedMs())
        clock.setActive(true)
        now = 11200L
        assertEquals(2700L, clock.elapsedMs())
        clock.reset(active = false)
        assertEquals(0L, clock.elapsedMs())

        val kanjiPrompt = QuestionPromptParser.parse("「案内」中的「案」读什么？")
        assertEquals("案内", kanjiPrompt.hero)
        assertEquals("案", kanjiPrompt.focusChar)
        assertEquals("只填写「案」在本词中的假名读音", kanjiPrompt.instruction)

        val ctxPrompt = QuestionPromptParser.parse("「万一に備える」中这一词怎么读？请写出「万一」的假名。")
        assertEquals("万一に備える", ctxPrompt.hero)
        assertEquals("sentence", ctxPrompt.heroKind)
        assertEquals("万一", ctxPrompt.focusChar)

        assertTrue(LearningStartingLevel.isSupplementalLevel(LearningStartingLevel.N2, LearningStartingLevel.N5))
        assertTrue(LearningStartingLevel.isSupplementalLevel(LearningStartingLevel.N2, LearningStartingLevel.N3))
        assertFalse(LearningStartingLevel.isSupplementalLevel(LearningStartingLevel.N2, LearningStartingLevel.N2))
        assertFalse(LearningStartingLevel.isSupplementalLevel(LearningStartingLevel.N4, LearningStartingLevel.N3))
    }

    @Test
    fun decode20261219Schemas() {
        val json = Json { ignoreUnknownKeys = true }
        val study = json.decodeFromString<KanaStudyState>(
            """
            {
              "day": "2026-12-19",
              "starterEnabled": true,
              "katakanaEligible": true,
              "n5StudyEnabled": true,
              "n4StudyEnabled": true,
              "formalToday": {
                "review": { "available": 6, "outstanding": 10, "sharedInProgress": true, "extraAvailable": true },
                "newStudyAvailable": true,
                "lessonInProgress": true
              },
              "due": 0,
              "newItems": 0,
              "dailyCompleted": true,
              "lesson": {
                "id": "l1",
                "mode": "daily",
                "position": 1,
                "total": 4,
                "question": { "id": "q1", "kind": "learn", "reviewPreview": true, "prompt": "あ", "reading": "a" }
              },
              "progress": {
                "recognition": 71, "listening": 71, "recognitionVerified": 71, "listeningVerified": 71,
                "total": 71, "nextDue": null, "reviewed": 71, "learned": 71,
                "levelReady": true, "exitPassed": true, "kanaGraduated": true
              }
            }
            """.trimIndent(),
        )
        assertEquals(6, study.formalToday?.review?.available)
        assertEquals(true, study.formalToday?.review?.sharedInProgress)
        assertEquals(true, study.lesson?.question?.reviewPreview)

        val sr = json.decodeFromString<StarterReviewState>(
            """
            {
              "due": 4,
              "nextDue": null,
              "session": {
                "id": "sr-1",
                "position": 1,
                "total": 4,
                "preview": {
                  "id": "11111111-1111-1111-1111-111111111111",
                  "cards": [{ "text": "あそこ", "reading": "あそこ", "meaning": "那里", "audio": "/audio/s1.mp3" }]
                },
                "question": {
                  "id": "q-prod",
                  "kind": "produce",
                  "prompt": "那里",
                  "consonantHint": "ask"
                }
              }
            }
            """.trimIndent(),
        )
        assertEquals("あそこ", sr.session?.preview?.cards?.first()?.text)
        assertEquals("ask", sr.session?.question?.consonantHint)

        val subStep = json.decodeFromString<StarterStep>(
            """{"kind":"substitution","zh":"这是书。","incorrect":true,"sourceSentence":{"text":"これは本です。","reading":"これはほんです。"}}""",
        )
        assertEquals("これは本です。", subStep.sourceSentence?.text)

        val subRes = json.decodeFromString<StarterStep>(
            """{"kind":"substitution-result","revealed":true,"text":"これは本です。","reading":"これはほんです。","zh":"这是书。","audio":"/audio/sub.mp3"}""",
        )
        assertEquals(true, subRes.revealed)
    }

    @Test
    fun romajiToKatakanaPreview() {
        assertEquals("スーパー", RomajiConverter.preview("su-pa-", RomajiConverter.Script.KATAKANA))
        assertEquals("コーヒー", RomajiConverter.preview("ko-hi-", RomajiConverter.Script.KATAKANA))
        assertEquals("ベッド", RomajiConverter.preview("beddo", RomajiConverter.Script.KATAKANA))
        assertEquals("ャ", RomajiConverter.preview("xya", RomajiConverter.Script.KATAKANA))
    }

    @Test
    fun answerDiffHighlightsMiddleMismatch() {
        val diff = AnswerDiffSegment.compute("さかな", "さかた")
        assertEquals("さか", diff.prefix)
        assertEquals("な", diff.difference)
        assertEquals("", diff.suffix)

        val same = AnswerDiffSegment.compute("あかい", "あかい")
        assertEquals("", same.difference)
    }

    @Test
    fun resolveRelativeAndAbsoluteURLs() {
        val localClient = CurveAPIClient(initialBaseURL = ServerEnvironment.localUrl + "/")
        assertEquals(ServerEnvironment.LOCAL, localClient.currentEnvironment)
        assertEquals("http://10.0.2.2:3000/audio/kana/a.mp3", localClient.resolveURL("/audio/kana/a.mp3"))
        assertEquals("http://10.0.2.2:3000/audio/n5/sample.mp3", localClient.resolveURL("audio/n5/sample.mp3"))
        assertEquals(
            "http://10.0.2.2:3000/api/study/audio/q1?script=katakana",
            localClient.resolveURL("/api/study/audio/q1?script=katakana"),
        )

        val prodClient = CurveAPIClient(initialBaseURL = ServerEnvironment.productionUrl)
        assertEquals(ServerEnvironment.PRODUCTION, prodClient.currentEnvironment)
        assertEquals("https://curve.ku10.com/api/v1/kana", prodClient.resolveURL("/api/v1/kana"))
    }

    @Test
    fun localServerEndToEndFlow() = runBlocking {
        val client = CurveAPIClient(initialBaseURL = "http://127.0.0.1:3000")
        val healthy = runCatching { client.checkHealth() }.getOrDefault(false)
        assumeTrue("Local Curve server not running on 127.0.0.1:3000", healthy)

        val chart: KanaChart = client.get("/kana")
        assertFalse(chart.basic.isEmpty())
        assertEquals("ん", chart.nasal.hiragana)
        val allCells = (chart.basic + chart.marked).flatMap { it.cells }.filterNotNull()
        assertEquals("di", allCells.find { it.hiragana == "ぢ" }?.inputKey)
        assertEquals("wo", allCells.find { it.hiragana == "を" }?.inputKey)

        val session: SessionResponse = client.post(
            "/session",
            buildJsonObject {
                put("action", "login")
                put("username", "demo")
                put("password", "curve123456")
            },
        )
        assertEquals("demo", session.account?.username)
        assertNotNull(session.account?.profile)

        val study: KanaStudyState = client.get("/study")
        assertTrue(study.progress.total > 0)
        assertNotNull(study.kanaBudget)

        val n4: CourseStudyState = client.get("/n4-study")
        assertTrue(n4.phase.isNotEmpty())

        val overview: LearningOverview = client.get("/progress")
        assertTrue(overview.phases.kana.total > 0)

        val started: KanaStudyResult = client.post(
            "/study",
            buildJsonObject {
                put("action", "start")
                put("mode", "daily")
            },
        )
        val question = started.state.lesson?.question
        assertNotNull(question)
        if (question?.audio != null) {
            val bytes = client.fetchAudioBytes(question.audio)
            assertTrue(bytes.size > 100)
        }
    }
}
