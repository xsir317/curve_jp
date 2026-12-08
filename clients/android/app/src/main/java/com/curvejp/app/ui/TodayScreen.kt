package com.curvejp.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.ActivityDay
import com.curvejp.app.core.CourseLevel
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.KanaStudyResult
import com.curvejp.app.core.KanaStudyState
import com.curvejp.app.core.LearningStartingLevel
import com.curvejp.app.core.MainTab
import com.curvejp.app.core.StudyDestination
import com.curvejp.app.core.TodayActivityResponse
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

enum class KanaStartMode(val apiValue: String?) {
    DAILY(null),
    EXIT("exit"),
    EXTRA_REVIEW("extra-review"),
}

@Composable
fun TodayScreen(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var study by remember { mutableStateOf<KanaStudyState?>(null) }
    var todayActivity by remember { mutableStateOf<ActivityDay?>(null) }
    var errorMessage by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var starting by remember { mutableStateOf(false) }

    val minutes = appState.account?.profile?.minutes ?: 10
    val showActivity = appState.account?.profile?.showLearningActivity == true

    suspend fun load() {
        loading = true
        errorMessage = ""
        try {
            val s: KanaStudyState = appState.api.get("/study")
            study = s
            todayActivity = if (showActivity) {
                appState.api.get<TodayActivityResponse>("/progress?view=today").today
            } else null
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            errorMessage = e.message ?: "加载失败，请重试。"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(appState.refreshToken, showActivity) {
        load()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.paper)
            .verticalScroll(rememberScrollState()),
    ) {
        CenteredPageColumn {
            if (loading && study == null) {
                CurvePanel {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator()
                        Text("正在加载今日安排…", color = palette.muted)
                    }
                }
            } else if (study != null) {
                val s = study!!
                val progress = s.progress
                val startingLevel = appState.account?.profile?.effectiveStartingLevel
                val exhausted = s.kanaBudget?.exhausted == true
                val showStarter = s.starterEnabled && progress.exitPassed
                val showStarterReview = showStarter && (s.starterReviewEnabled ?: progress.kanaGraduated)
                val showRegular = (s.regularMaterialEnabled == true) && s.katakanaEligible
                val advancedStart = LearningStartingLevel.startsAtOrAbove(startingLevel, LearningStartingLevel.N5)
                val directStart = LearningStartingLevel.startsAtOrAbove(startingLevel, LearningStartingLevel.N4)

                val enabledCourses = listOfNotNull(
                    if (s.n4StudyEnabled == true) CourseLevel.N4 else null,
                    if (s.n3StudyEnabled == true) CourseLevel.N3 else null,
                    if (s.n2StudyEnabled == true) CourseLevel.N2 else null,
                    if (s.n1StudyEnabled == true) CourseLevel.N1 else null,
                )
                val primaryCourses = enabledCourses.filter { it.startingLevel == startingLevel }
                val higherCourses = enabledCourses.filter { course ->
                    if (course.startingLevel == startingLevel) return@filter false
                    val cLevel = course.startingLevel
                    !(directStart && cLevel != null && LearningStartingLevel.startsAtOrAbove(startingLevel, cLevel))
                }
                val lowerCourses = if (directStart) {
                    enabledCourses.filter { course ->
                        val cLevel = course.startingLevel
                        cLevel != null && cLevel != startingLevel && LearningStartingLevel.startsAtOrAbove(startingLevel, cLevel)
                    }.reversed()
                } else emptyList()
                val lowerN5 = directStart && s.n5StudyEnabled == true
                val showPrimaryN5 = !directStart && s.n5StudyEnabled == true && (advancedStart || progress.kanaGraduated)
                val showSecondaryN5 = !directStart && s.n5StudyEnabled == true && !showPrimaryN5

                val phaseSummary = when {
                    advancedStart && startingLevel != null -> "学习起点 · ${startingLevel.id}"
                    progress.kanaGraduated -> "平假名入门已完成"
                    progress.exitPassed -> "已通过平假名阶段测试"
                    else -> "平假名 · 已认识 ${progress.recognitionVerified} / ${progress.total}"
                }

                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("今日", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                    Text(phaseSummary, fontSize = 14.sp, color = palette.muted)
                }

                primaryCourses.forEach { level ->
                    CurvePanel {
                        Text(level.title, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        CurvePrimaryButton("进入 ${level.title}", onClick = {
                            appState.openStudy(StudyDestination.CourseStudy(level))
                        })
                    }
                }

                if (showPrimaryN5) {
                    CurvePanel {
                        Text("N5 日课", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        CurvePrimaryButton("继续新学与复习", onClick = {
                            appState.openStudy(StudyDestination.N5Study(readingEnabled = showRegular))
                        })
                    }
                }

                if (showRegular) {
                    CurvePanel {
                        Text("常规期阅读", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        if (directStart || s.n5StudyEnabled == true) {
                            CurveSecondaryButton("进入阅读课", onClick = {
                                appState.openStudy(StudyDestination.RegularReading)
                            })
                        } else {
                            CurvePrimaryButton("进入阅读课", onClick = {
                                appState.openStudy(StudyDestination.RegularReading)
                            })
                        }
                    }
                }

                if (s.katakanaEligible) {
                    CurvePanel {
                        Text("片假名", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        Text("对照认识的平假名学习字形，再拼读外来词。", fontSize = 14.sp, color = palette.muted)
                        if (directStart || showRegular || s.n5StudyEnabled == true) {
                            CurveSecondaryButton("进入片假名单元", onClick = {
                                appState.openStudy(StudyDestination.KatakanaHome)
                            })
                        } else {
                            CurvePrimaryButton("进入片假名单元", onClick = {
                                appState.openStudy(StudyDestination.KatakanaHome)
                            })
                        }
                    }
                }

                if (showStarter) {
                    CurvePanel {
                        Text("起步期课程", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        Text(
                            if (exhausted) "今天练到这里。想继续时，可以进入起步期。" else "从短对话开始，练习逐句听写和替换表达。",
                            fontSize = 14.sp,
                            color = palette.muted,
                        )
                        if (directStart || exhausted || s.katakanaEligible) {
                            CurveSecondaryButton("进入起步期", onClick = {
                                appState.openStudy(StudyDestination.StarterLesson)
                            })
                        } else {
                            CurvePrimaryButton("进入起步期", onClick = {
                                appState.openStudy(StudyDestination.StarterLesson)
                            })
                        }
                        if (showStarterReview) {
                            CurveSecondaryButton("起步课复习", onClick = {
                                appState.openStudy(StudyDestination.StarterReview())
                            })
                        }
                    }
                }

                if (!directStart && progress.kanaGraduated && !showStarter) {
                    Text("起步课暂未开放。", fontSize = 14.sp, color = palette.muted)
                }

                if (!directStart && !progress.kanaGraduated) {
                    KanaPlanCard(
                        study = s,
                        minutes = minutes,
                        katakana = false,
                        busy = starting,
                        onOpenSettings = { appState.selectedTab = MainTab.SETTINGS },
                        onOpenMedia = { appState.selectedTab = MainTab.MEDIA },
                        onStart = { mode ->
                            scope.launch {
                                starting = true
                                errorMessage = ""
                                try {
                                    val body = buildJsonObject {
                                        put("action", "start")
                                        mode.apiValue?.let { put("mode", it) }
                                    }
                                    val res: KanaStudyResult = appState.api.post("/study", body)
                                    study = res.state
                                    if (res.state.lesson?.question != null && !res.state.progress.kanaGraduated) {
                                        appState.openStudy(StudyDestination.HiraganaLesson(res.state))
                                    }
                                } catch (e: Exception) {
                                    appState.handlePossibleAuthError(e)
                                    errorMessage = e.message ?: "启动失败，请重试。"
                                } finally {
                                    starting = false
                                }
                            }
                        },
                    )
                }

                if (showSecondaryN5) {
                    CurvePanel {
                        Text("N5 日课", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        CurveSecondaryButton("继续新学与复习", onClick = {
                            appState.openStudy(StudyDestination.N5Study(readingEnabled = showRegular))
                        })
                    }
                }

                higherCourses.forEach { level ->
                    CurvePanel {
                        Text(level.title, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        CurveSecondaryButton("进入 ${level.title}", onClick = {
                            appState.openStudy(StudyDestination.CourseStudy(level))
                        })
                    }
                }

                if (lowerCourses.isNotEmpty() || lowerN5) {
                    CurvePanel {
                        Text("补学课程", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        lowerCourses.forEach { level ->
                            CurveSecondaryButton("进入 ${level.title}", onClick = {
                                appState.openStudy(StudyDestination.CourseStudy(level))
                            })
                        }
                        if (lowerN5) {
                            CurveSecondaryButton("进入 N5 日课", onClick = {
                                appState.openStudy(StudyDestination.N5Study(readingEnabled = showRegular))
                            })
                        }
                    }
                }

                if (showActivity && todayActivity != null) {
                    val act = todayActivity!!
                    CurvePanel {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("今日学习量", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                            Text(
                                "看学习日历",
                                fontSize = 14.sp,
                                color = palette.accent,
                                textDecoration = TextDecoration.Underline,
                                modifier = Modifier.clickable { appState.selectedTab = MainTab.PROGRESS },
                            )
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            CurveMetricTile("初练知识点", "${act.newItems} 个", Modifier.weight(1f))
                            CurveMetricTile("已作答", "${act.answers} 题", Modifier.weight(1f))
                            CurveMetricTile("其中复习", "${act.reviews} 题", Modifier.weight(1f))
                        }
                    }
                }
            }

            if (errorMessage.isNotEmpty()) {
                CurveErrorBanner(errorMessage, reloadLabel = "重新加载") {
                    scope.launch { load() }
                }
            }
        }
    }
}

@Composable
fun KanaPlanCard(
    study: KanaStudyState,
    minutes: Int,
    katakana: Boolean,
    busy: Boolean,
    onOpenSettings: () -> Unit,
    onOpenMedia: (() -> Unit)? = null,
    onStart: (KanaStartMode) -> Unit,
) {
    val palette = LocalCurvePalette.current
    val active = study.lesson?.question != null
    val budgetExhausted = study.kanaBudget?.exhausted == true && !active
    val extraReviewAvailable = study.kanaBudget?.extraReviewAvailable == true && !active
    val canBegin = !budgetExhausted && (active || study.due > 0 || (!study.dailyCompleted && study.newItems > 0))
    val canStartExit = study.progress.levelReady && !study.progress.exitPassed && !active
    val heading = if (katakana || !study.progress.exitPassed) "今天这一节" else "平假名复习"
    val isPrimary = katakana || !study.starterEnabled || !study.progress.exitPassed
    val exitLabel = if (katakana) "片假名入门验证" else "平假名阶段测试"
    val startLabel = when {
        active && study.lesson?.mode == "exit" -> if (katakana) "继续入门验证" else "继续阶段测试"
        active -> "继续学习"
        study.due > 0 && (study.dailyCompleted || study.newItems == 0) -> "开始复习"
        else -> "开始学习"
    }

    CurvePanel {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(heading, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            Text(
                "每日安排 $minutes 分钟",
                fontSize = 14.sp,
                color = palette.accent,
                textDecoration = TextDecoration.Underline,
                modifier = Modifier.clickable(onClick = onOpenSettings),
            )
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            CurveMetricTile("待复习", "${study.due} 项", Modifier.weight(1f))
            CurveMetricTile("可新学", "${study.newItems} 个", Modifier.weight(1f))
        }
        if (canBegin) {
            if (isPrimary) {
                CurvePrimaryButton(if (busy) "请稍等…" else startLabel, enabled = !busy, onClick = { onStart(KanaStartMode.DAILY) })
            } else {
                CurveSecondaryButton(if (busy) "请稍等…" else startLabel, enabled = !busy, onClick = { onStart(KanaStartMode.DAILY) })
            }
        } else if (budgetExhausted) {
            Text("今天练到这里。", fontSize = 14.sp, color = palette.muted)
            if (extraReviewAvailable) {
                CurveSecondaryButton(
                    if (busy) "请稍等…" else "再练一组",
                    enabled = !busy,
                    onClick = { onStart(KanaStartMode.EXTRA_REVIEW) },
                )
            }
        } else if (study.dailyCompleted || !canStartExit) {
            Text(
                if (study.dailyCompleted) "今天这一节已完成。" else "今天暂时没有要练的字。",
                fontSize = 14.sp,
                color = palette.muted,
            )
        }
        if (canStartExit) {
            if (canBegin) {
                CurveSecondaryButton(exitLabel, enabled = !busy, onClick = { onStart(KanaStartMode.EXIT) })
            } else {
                CurvePrimaryButton(exitLabel, enabled = !busy, onClick = { onStart(KanaStartMode.EXIT) })
            }
            Text("20 题中答对至少 18 题即可通过。", fontSize = 13.sp, color = palette.muted)
        }
        if (!canBegin && study.dailyCompleted && !katakana && onOpenMedia != null) {
            CurveSecondaryButton("看看日语影视推荐", onClick = onOpenMedia)
        }
    }
}
