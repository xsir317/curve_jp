package com.curvejp.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.CourseCard
import com.curvejp.app.core.CourseExample
import com.curvejp.app.core.CourseLevel
import com.curvejp.app.core.CourseQuestion
import com.curvejp.app.core.CourseStudyFeedback
import com.curvejp.app.core.CourseStudyState
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.UUID

@Composable
fun CourseStudyScreen(
    appState: CurveAppState,
    level: CourseLevel,
    onExit: () -> Unit,
) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var state by remember(level) { mutableStateOf<CourseStudyState?>(null) }
    var busy by remember { mutableStateOf(false) }
    var failureMsg by remember { mutableStateOf("") }
    var retryPayload by remember { mutableStateOf<JsonObject?>(null) }
    var shownAtMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var attemptCounter by remember { mutableIntStateOf(0) }

    val session = state?.session
    val step = session?.step
    val feedback = if (step?.kind == "question") step.feedback else null
    val canContinue = when {
        step == null -> false
        step.kind == "card" -> true
        else -> feedback?.correct == true || feedback?.accepted != null
    }

    suspend fun load() {
        busy = true
        failureMsg = ""
        retryPayload = null
        try {
            state = appState.api.get(level.endpoint)
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            failureMsg = e.message ?: "加载课程失败。"
        } finally {
            busy = false
        }
    }

    fun submit(payload: JsonObject) {
        if (busy) return
        busy = true
        failureMsg = ""
        retryPayload = null
        appState.audio.stop()
        scope.launch {
            try {
                state = appState.api.post(level.endpoint, payload)
                if (payload["action"].toString().contains("answer")) {
                    attemptCounter++
                    shownAtMs = System.currentTimeMillis()
                }
            } catch (e: Exception) {
                appState.handlePossibleAuthError(e)
                failureMsg = e.message ?: "课程操作暂时无法提交。"
                retryPayload = payload
            } finally {
                busy = false
            }
        }
    }

    fun submitAnswer(sessionId: String, stepId: String, value: String) {
        val elapsed = (System.currentTimeMillis() - shownAtMs).coerceIn(0L, 86_400_000L)
        submit(
            buildJsonObject {
                put("action", "answer")
                put("sessionId", sessionId)
                put("stepId", stepId)
                put("attemptId", UUID.randomUUID().toString().lowercase())
                put("answer", value)
                put("elapsedMs", elapsed)
            },
        )
    }

    LaunchedEffect(level) { load() }
    LaunchedEffect(step?.id) { shownAtMs = System.currentTimeMillis() }
    DisposableEffect(Unit) { onDispose { appState.audio.stop() } }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar(
            exitTitle = "返回今日",
            title = level.title,
            trailingText = session?.let { "第 ${it.cursor + 1} / ${it.total} 步" },
            disabled = busy,
            onExit = onExit,
        )

        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                if (state == null && failureMsg.isEmpty()) {
                    CurvePanel {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator()
                            Text("正在加载课程…", color = palette.muted)
                        }
                    }
                }

                if (failureMsg.isNotEmpty()) {
                    CurvePanel {
                        Text(failureMsg, fontSize = 15.sp, color = palette.incorrect)
                        retryPayload?.let { r ->
                            CurveSecondaryButton("重试提交", enabled = !busy, onClick = { submit(r) })
                        }
                        CurveSecondaryButton("重新加载", enabled = !busy, onClick = { scope.launch { load() } })
                    }
                }

                if (state?.phase == "locked") {
                    CurvePanel {
                        Text(
                            if (level.isTextOnly) "N3 课程暂未开放" else "完成 N5 正式日课后开放 N4",
                            fontSize = 19.sp,
                            fontWeight = FontWeight.Bold,
                            color = palette.ink,
                        )
                        CurveSecondaryButton("返回今日", onClick = onExit)
                    }
                }

                if (session != null && step != null) {
                    CurvePanel {
                        Text(session.title, fontSize = 13.sp, color = palette.muted)

                        if (step.kind == "card" && step.card != null) {
                            val card = step.card
                            Text(
                                card.title,
                                style = if (card.kind == "vocabulary") CurveType.japanese(24f, FontWeight.SemiBold)
                                else androidx.compose.ui.text.TextStyle(fontSize = 22.sp, fontWeight = FontWeight.Bold),
                                color = palette.ink,
                            )
                            Text(cardCategoryBadge(card, level.isTextOnly), fontSize = 13.sp, color = palette.muted)
                            CourseCardBody(appState = appState, card = card, textOnly = level.isTextOnly)
                        } else if (step.kind == "question" && step.question != null) {
                            Text(
                                if (session.mode == "review") "到期复习" else "练习",
                                fontSize = 20.sp,
                                fontWeight = FontWeight.Bold,
                                color = palette.ink,
                            )
                            CourseQuestionBody(
                                appState = appState,
                                question = step.question,
                                feedback = feedback,
                                canContinue = canContinue,
                                disabled = busy || retryPayload != null,
                                resetKey = "${step.id}-$attemptCounter",
                                onAnswer = { ans -> submitAnswer(session.id, step.id, ans.orEmpty()) },
                            )
                        }

                        if (feedback != null && !feedback.correct && feedback.accepted == null) {
                            CurveSecondaryButton(
                                text = "查看参考答案",
                                enabled = !busy && retryPayload == null,
                                onClick = {
                                    submit(
                                        buildJsonObject {
                                            put("action", "reveal")
                                            put("sessionId", session.id)
                                            put("stepId", step.id)
                                        },
                                    )
                                },
                            )
                        }

                        if (canContinue) {
                            val nextLabel = when {
                                step.kind == "card" -> "开始练习"
                                session.cursor + 1 == session.total -> "完成"
                                else -> "继续"
                            }
                            CurvePrimaryButton(
                                text = if (busy) "请稍等…" else nextLabel,
                                enabled = !busy && retryPayload == null,
                                onClick = {
                                    submit(
                                        buildJsonObject {
                                            put("action", "next")
                                            put("sessionId", session.id)
                                            put("stepId", step.id)
                                        },
                                    )
                                },
                            )
                        }
                    }
                }

                val loaded = state
                if (loaded != null && session == null && loaded.phase != "locked") {
                    CurvePanel {
                        Text("到期复习", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                        if (loaded.due > 0) {
                            CurvePrimaryButton(
                                text = if (busy) "请稍等…" else "开始复习 · ${loaded.due} 项",
                                enabled = !busy && retryPayload == null,
                                onClick = { submit(buildJsonObject { put("action", "review") }) },
                            )
                        } else {
                            Text("当前没有到期的复习。", fontSize = 14.sp, color = palette.muted)
                        }
                    }

                    CourseModuleCatalog(
                        state = loaded,
                        disabled = busy || retryPayload != null,
                        onStart = { lessonId ->
                            submit(buildJsonObject { put("action", "start"); put("lessonId", lessonId) })
                        },
                    )
                }
            }
        }
    }
}

private fun cardCategoryBadge(card: CourseCard, textOnly: Boolean): String {
    val base = when (card.kind) {
        "vocabulary" -> "词汇"
        "grammar" -> "语法"
        "contrast" -> "辨析"
        "scene" -> if (textOnly) "场景阅读" else "场景听读"
        else -> card.kind
    }
    return when (card.importance) {
        "high" -> "$base · 重点"
        "low" -> "$base · 低优先"
        else -> base
    }
}

@Composable
private fun CourseCardBody(
    appState: CurveAppState,
    card: CourseCard,
    textOnly: Boolean,
) {
    val palette = LocalCurvePalette.current
    val isScene = card.kind == "scene"
    var sceneExpanded by remember(card.id, textOnly) { mutableStateOf(textOnly) }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (card.reading != null && card.reading != card.title) {
            Text(card.reading, style = CurveType.japanese(17f), color = palette.accent)
        }
        if (!textOnly && card.audio != null) {
            CurveAudioControls(appState.audio, listOf(card.audio), label = "播放读音")
        }
        Text(card.explanation, fontSize = 15.sp, color = palette.ink, lineHeight = 23.sp)

        if (!card.zhTrap.isNullOrEmpty()) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(palette.paper)
                    .padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text("中日词义提醒", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.accent)
                Text(card.zhTrap, fontSize = 14.sp, color = palette.ink, lineHeight = 20.sp)
            }
        }

        val sceneAudios = if (isScene) card.examples.mapNotNull { it.audio } else emptyList()
        if (!textOnly && sceneAudios.isNotEmpty()) {
            CurveAudioControls(appState.audio, sceneAudios, label = "播放整段")
        }

        if (isScene) {
            Text(
                text = (if (sceneExpanded) "▾ " else "▸ ") + "查看原文、假名和译文",
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = palette.accent,
                modifier = Modifier.clickable { sceneExpanded = !sceneExpanded },
            )
            if (sceneExpanded) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    card.examples.forEach { ex ->
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            if (!ex.role.isNullOrEmpty()) {
                                Text(ex.role, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = palette.muted)
                            }
                            CourseExampleContent(ex)
                        }
                    }
                }
            }
        } else if (card.examples.isNotEmpty()) {
            HorizontalDivider(color = palette.line)
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                card.examples.forEach { ex ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        CourseExampleContent(ex)
                        if (!textOnly && ex.audio != null) {
                            CurveAudioControls(appState.audio, listOf(ex.audio), label = "播放例句")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CourseExampleContent(ex: CourseExample) {
    val palette = LocalCurvePalette.current
    Text(ex.text, style = CurveType.japanese(19f, lineHeightMultiplier = 1.6f), color = palette.ink)
    if (ex.reading != ex.text) {
        Text(ex.reading, style = CurveType.japanese(14f), color = palette.muted)
    }
    Text(ex.meaning, fontSize = 14.sp, color = palette.muted)
}

@Composable
private fun CourseQuestionBody(
    appState: CurveAppState,
    question: CourseQuestion,
    feedback: CourseStudyFeedback?,
    canContinue: Boolean,
    disabled: Boolean,
    resetKey: String,
    onAnswer: (String?) -> Unit,
) {
    val palette = LocalCurvePalette.current
    var clipsExpanded by remember(resetKey) { mutableStateOf(false) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (question.audio != null) {
            CurveAudioControls(appState.audio, listOf(question.audio), label = "播放录音")
        }

        val clips = question.audioClips.orEmpty()
        if (clips.isNotEmpty()) {
            CurveAudioControls(appState.audio, clips.map { it.audio }, label = "重听整段")
            Text(
                text = (if (clipsExpanded) "▾ " else "▸ ") + "分句重听",
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = palette.accent,
                modifier = Modifier.clickable { clipsExpanded = !clipsExpanded },
            )
            if (clipsExpanded) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    clips.forEachIndexed { idx, clip ->
                        val roleSuffix = clip.role?.let { "（$it）" }.orEmpty()
                        CurveAudioControls(appState.audio, listOf(clip.audio), label = "播放第 ${idx + 1} 句$roleSuffix")
                    }
                }
            }
        }

        if (canContinue) {
            Text(question.prompt, style = CurveType.japanese(17f, lineHeightMultiplier = 1.6f), color = palette.ink)
        } else if (question.kind == "choice") {
            Text(question.prompt, style = CurveType.japanese(17f, lineHeightMultiplier = 1.6f), color = palette.ink)
            question.options.orEmpty().forEach { opt ->
                CurveSecondaryButton(opt, enabled = !disabled, onClick = { onAnswer(opt) })
            }
            CurveMinimalButton("不知道", enabled = !disabled, onClick = { onAnswer(null) })
        } else {
            Text(question.prompt, style = CurveType.japanese(17f, lineHeightMultiplier = 1.6f), color = palette.ink)
            CurveAnswerForm(
                instruction = if (question.kind == "reading") "键入读音（假名或罗马字）" else "键入答案",
                busy = disabled,
                showInputGuide = question.kind == "reading",
                resetKey = resetKey,
                onAnswer = onAnswer,
            )
        }

        if (feedback != null) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    feedback.message,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (feedback.correct) palette.correct else palette.incorrect,
                )
                if (!feedback.accepted.isNullOrEmpty()) {
                    Text(
                        "参考答案 · ${feedback.accepted.joinToString("／")}",
                        style = CurveType.japanese(17f),
                        color = palette.ink,
                    )
                }
            }
        }
    }
}

@Composable
private fun CourseModuleCatalog(
    state: CourseStudyState,
    disabled: Boolean,
    onStart: (String) -> Unit,
) {
    val palette = LocalCurvePalette.current
    val totalLessons = state.modules.sumOf { it.lessons.size }
    val completedLessons = state.modules.sumOf { m -> m.lessons.count { it.status == "done" } }
    val quota = state.newStudy
    val canStartNew = quota == null || quota.nextLessonSize <= quota.remaining

    CurvePanel {
        Text("课程目录", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = palette.ink)
        Text("已完成 $completedLessons / $totalLessons 课", fontSize = 14.sp, color = palette.muted)

        if (quota != null && !canStartNew) {
            Text(
                "今日还能安排 ${quota.remaining} 项新学，这课需要 ${quota.nextLessonSize} 项，明天可以继续。",
                fontSize = 14.sp,
                color = palette.muted,
            )
        }

        state.modules.forEach { module ->
            var expanded by remember(module.id) {
                mutableStateOf(module.lessons.any { it.status == "ready" })
            }
            val doneCount = module.lessons.count { it.status == "done" }
            HorizontalDivider(color = palette.line)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { expanded = !expanded }
                    .padding(vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    (if (expanded) "▾ " else "▸ ") + module.title,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = palette.ink,
                    modifier = Modifier.weight(1f),
                )
                Text("$doneCount / ${module.lessons.size} 课", fontSize = 13.sp, color = palette.muted)
            }
            if (expanded) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    module.lessons.forEach { lesson ->
                        if (lesson.status == "ready") {
                            CurvePrimaryButton(
                                text = "开始「${lesson.title}」",
                                enabled = !disabled && canStartNew,
                                onClick = { onStart(lesson.id) },
                            )
                        } else {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(lesson.title, fontSize = 15.sp, color = palette.ink, modifier = Modifier.weight(1f))
                                Text(
                                    if (lesson.status == "done") "已完成" else "待开放",
                                    fontSize = 13.sp,
                                    color = if (lesson.status == "done") palette.correct else palette.muted,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
