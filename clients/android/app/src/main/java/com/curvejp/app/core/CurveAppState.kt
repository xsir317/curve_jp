package com.curvejp.app.core

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

enum class MainTab(val title: String) {
    TODAY("今日"),
    PROGRESS("进度"),
    KANA("五十音图"),
    SETTINGS("设置"),
}

sealed interface StudyDestination {
    data class HiraganaLesson(val initial: KanaStudyState) : StudyDestination
    data object KatakanaHome : StudyDestination
    data class KatakanaLesson(val initial: KanaStudyState) : StudyDestination
    data object StarterLesson : StudyDestination
    data class StarterReview(val focus: String? = null) : StudyDestination
    data class StarterConcepts(val highlightId: String? = null) : StudyDestination
    data class N5Study(val readingEnabled: Boolean) : StudyDestination
    data class CourseStudy(val level: CourseLevel) : StudyDestination
    data object RegularReading : StudyDestination
    data object FixedListening : StudyDestination
}

enum class AuthPhase { LOADING, UNAUTHENTICATED, NEEDS_PROFILE, READY }

class CurveAppState(context: Context) {
    val api = CurveAPIClient(context.applicationContext)
    val audio = AudioPlayerManager(context.applicationContext, api)

    var serverURL by mutableStateOf(api.baseURL)
    var serverEnvironment by mutableStateOf(api.currentEnvironment)
    var account by mutableStateOf<Account?>(null)
    var authPhase by mutableStateOf(AuthPhase.LOADING)
    var bootstrapError by mutableStateOf<String?>(null)
    var busy by mutableStateOf(false)

    var selectedTab by mutableStateOf(MainTab.TODAY)
    var activeStudy by mutableStateOf<StudyDestination?>(null)
    var showPublicKanaChart by mutableStateOf(false)
    var refreshToken by mutableIntStateOf(0)

    suspend fun bootstrap() {
        authPhase = AuthPhase.LOADING
        bootstrapError = null
        try {
            val res: SessionResponse = api.get("/session")
            applyAccount(res.account)
        } catch (e: Exception) {
            bootstrapError = e.message ?: "无法连接到服务。"
        }
    }

    suspend fun updateServerURL(raw: String) {
        audio.stop()
        serverURL = api.updateBaseURL(raw)
        serverEnvironment = api.currentEnvironment
        account = null
        activeStudy = null
        bootstrap()
    }

    suspend fun selectServerEnvironment(env: ServerEnvironment) {
        val preset = env.presetUrl
        if (preset != null) {
            updateServerURL(preset)
        } else {
            serverEnvironment = ServerEnvironment.CUSTOM
        }
    }

    suspend fun login(username: String, password: String) {
        busy = true
        try {
            val res: SessionResponse = api.post(
                "/session",
                buildJsonObject {
                    put("action", "login")
                    put("username", username.trim())
                    put("password", password)
                },
            )
            applyAccount(res.account)
            refreshToken++
        } finally {
            busy = false
        }
    }

    suspend fun register(username: String, password: String, inviteCode: String) {
        busy = true
        try {
            val res: SessionResponse = api.post(
                "/session",
                buildJsonObject {
                    put("action", "register")
                    put("username", username.trim())
                    put("password", password)
                    put("inviteCode", inviteCode.trim())
                },
            )
            applyAccount(res.account)
            refreshToken++
        } finally {
            busy = false
        }
    }

    suspend fun logout() {
        audio.stop()
        busy = true
        try {
            runCatching {
                api.post<SessionResponse>("/session", buildJsonObject { put("action", "logout") })
            }
            api.cookieJar.clear()
            activeStudy = null
            selectedTab = MainTab.TODAY
            applyAccount(null)
        } finally {
            busy = false
        }
    }

    suspend fun saveProfile(profile: Profile) {
        busy = true
        try {
            val res: SessionResponse = api.post(
                "/profile",
                buildJsonObject {
                    put("goals", buildJsonArray { profile.goals.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) } })
                    put("minutes", profile.minutes)
                    put("domains", buildJsonArray { profile.domains.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) } })
                    put("showLearningActivity", profile.showLearningActivity)
                    profile.startingLevel?.let { put("startingLevel", it) }
                },
            )
            applyAccount(res.account)
            refreshToken++
        } finally {
            busy = false
        }
    }

    fun handlePossibleAuthError(e: Throwable) {
        if (e is CurveAPIException && e.isAuthRequired) {
            audio.stop()
            activeStudy = null
            applyAccount(null)
        }
    }

    fun openStudy(destination: StudyDestination) {
        audio.stop()
        activeStudy = destination
    }

    fun exitStudy() {
        audio.stop()
        activeStudy = null
        refreshToken++
    }

    private fun applyAccount(acc: Account?) {
        account = acc
        authPhase = when {
            acc == null -> AuthPhase.UNAUTHENTICATED
            acc.profile == null -> AuthPhase.NEEDS_PROFILE
            else -> AuthPhase.READY
        }
    }
}

object CurveDateFormatter {
    private val shanghaiZone = ZoneId.of("Asia/Shanghai")
    private val reviewFmt = DateTimeFormatter.ofPattern("M月d日 HH:mm").withZone(shanghaiZone)
    private val shortDateFmt = DateTimeFormatter.ofPattern("yyyy年M月d日").withZone(shanghaiZone)

    fun formatReviewTime(iso: String): String = runCatching {
        val instant = Instant.parse(iso)
        if (!instant.isAfter(Instant.now())) "已到期" else reviewFmt.format(instant)
    }.getOrDefault(iso)

    fun formatShortDate(iso: String): String = runCatching {
        shortDateFmt.format(Instant.parse(iso))
    }.getOrDefault(iso)

    fun formatCalendarDay(yyyyMMdd: String): String {
        val parts = yyyyMMdd.split("-")
        if (parts.size != 3) return yyyyMMdd
        val y = parts[0].toIntOrNull() ?: return yyyyMMdd
        val m = parts[1].toIntOrNull() ?: return yyyyMMdd
        val d = parts[2].toIntOrNull() ?: return yyyyMMdd
        return "${y}年${m}月${d}日"
    }
}
