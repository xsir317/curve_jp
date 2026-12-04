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
                val startingLevel = LearningStartingLevel.fromId(appState.account?.profile?.startingLevel)
                val showStarter = s.starterEnabled && progress.exitPassed
                val showStarterReview = showStarter && (s.starterReviewEnabled ?: progress.kanaGraduated)
                val showRegular = (s.regularMaterialEnabled == true) && s.katakanaEligible
                val showN5 = s.n5StudyEnabled == true
                val showN4 = s.n4StudyEnabled == true
                val showN3 = s.n3StudyEnabled == true
                val preferN4 = startingLevel == LearningStartingLevel.N4 && showN4
                val phaseSummary = when {
                    preferN4 -> "学习起点：已有 N4 基础"
                    startingLevel == LearningStartingLevel.N5 && showN5 -> "学习起点：已有 N5 基础"
                    progress.kanaGraduated -> "假名入门已完成"
                    progress.exitPassed -> "已通过平假名阶段测试"
                    else -> "平假名 · 已认识 ${progress.recognitionVerified} / ${progress.total}"
                }

                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("今日", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                    Text(phaseSummary, fontSize = 14.sp, color = palette.muted)
                }

                if (preferN4) {
                    CurvePanel {
                        Text("N4 课程", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        Text("按模块学习 N4 词汇、语法、辨析与场景听读，并安排到期复习。", fontSize = 14.sp, color = palette.muted)
                        CurvePrimaryButton("进入 N4 课程", onClick = {
                            appState.openStudy(StudyDestination.CourseStudy(CourseLevel.N4))
                        })
                    }
                }

                if (showN5) {
                    CurvePanel {
                        Text("N5 日课", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        if (preferN4) {
                            CurveSecondaryButton("继续新学与复习", onClick = {
                                appState.openStudy(StudyDestination.N5Study(readingEnabled = showRegular))
                            })
                        } else {
                            CurvePrimaryButton("继续新学与复习", onClick = {
                                appState.openStudy(StudyDestination.N5Study(readingEnabled = showRegular))
                            })
                        }
                    }
                }

                if (showN4 && !preferN4) {
                    CurvePanel {
                        Text("N4 课程", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        Text("按模块学习 N4 词汇、语法、辨析与场景听读，并安排到期复习。", fontSize = 14.sp, color = palette.muted)
                        if (showN5) {
                            CurveSecondaryButton("进入 N4 课程", onClick = {
                                appState.openStudy(StudyDestination.CourseStudy(CourseLevel.N4))
                            })
                        } else {
                            CurvePrimaryButton("进入 N4 课程", onClick = {
                                appState.openStudy(StudyDestination.CourseStudy(CourseLevel.N4))
                            })
                        }
                    }
                }

                if (showN3) {
                    CurvePanel {
                        Text("N3 课程（纯文本预览）", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        Text("当前为纯文本预览版，不含配音。", fontSize = 14.sp, color = palette.muted)
                        CurveSecondaryButton("进入 N3 课程", onClick = {
                            appState.openStudy(StudyDestination.CourseStudy(CourseLevel.N3))
                        })
                    }
                }

                if (showRegular) {
                    CurvePanel {
                        Text("常规期阅读", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        if (showN5 || showN4) {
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
                        if (showRegular || showN5 || showN4) {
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
                        Text("从短对话开始，练习逐句听写和替换表达。", fontSize = 14.sp, color = palette.muted)
                        if (s.katakanaEligible || showN5 || showN4) {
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

                if (progress.kanaGraduated && !showStarter && !showN5 && !showN4) {
                    Text("起步课暂未开放。", fontSize = 14.sp, color = palette.muted)
                }

                if (!progress.kanaGraduated) {
                    KanaPlanCard(
                        study = s,
                        minutes = minutes,
                        katakana = false,
                        busy = starting,
                        onOpenSettings = { appState.selectedTab = MainTab.SETTINGS },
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
    onStart: (KanaStartMode) -> Unit,
) {
    val palette = LocalCurvePalette.current
    val active = study.lesson?.question != null
    val budgetExhausted = study.kanaBudget?.exhausted == true && !active
    val extraReviewAvailable = study.kanaBudget?.extraReviewAvailable == true && !active
    val canBegin = !budgetExhausted && (active || study.due > 0 || (!study.dailyCompleted && study.newItems > 0))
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
        } else {
            Text(
                if (study.dailyCompleted) "今天这一节已完成。" else "今天暂时没有要练的字。",
                fontSize = 14.sp,
                color = palette.muted,
            )
        }
        if (study.progress.levelReady && !study.progress.exitPassed && !active) {
            CurveSecondaryButton(exitLabel, enabled = !busy, onClick = { onStart(KanaStartMode.EXIT) })
            Text("20 题中答对至少 18 题即可通过。", fontSize = 13.sp, color = palette.muted)
        }
    }
}
