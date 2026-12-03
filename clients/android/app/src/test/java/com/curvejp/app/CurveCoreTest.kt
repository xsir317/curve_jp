package com.curvejp.app

import com.curvejp.app.core.AnswerDiffSegment
import com.curvejp.app.core.CurveAPIClient
import com.curvejp.app.core.KanaChart
import com.curvejp.app.core.KanaStudyResult
import com.curvejp.app.core.KanaStudyState
import com.curvejp.app.core.LearningOverview
import com.curvejp.app.core.RomajiConverter
import com.curvejp.app.core.ServerEnvironment
import com.curvejp.app.core.SessionResponse
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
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
        assertEquals("かn", RomajiConverter.preview("kan"))
        assertEquals("かん", RomajiConverter.preview("kan'"))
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
        assertEquals("https://curve.pbpacer.com/api/v1/kana", prodClient.resolveURL("/api/v1/kana"))
    }

    @Test
    fun localServerEndToEndFlow() = runBlocking {
        val client = CurveAPIClient(initialBaseURL = "http://127.0.0.1:3000")
        val healthy = runCatching { client.checkHealth() }.getOrDefault(false)
        assumeTrue("Local Curve server not running on 127.0.0.1:3000", healthy)

        val chart: KanaChart = client.get("/kana")
        assertFalse(chart.basic.isEmpty())
        assertEquals("ん", chart.nasal.hiragana)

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
