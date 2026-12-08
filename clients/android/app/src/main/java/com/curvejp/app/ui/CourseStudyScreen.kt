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
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.ContentIssueInput
import com.curvejp.app.core.ContentIssueLocation
import com.curvejp.app.core.CourseCard
import com.curvejp.app.core.CourseExample
import com.curvejp.app.core.CourseLevel
import com.curvejp.app.core.CourseQuestion
import com.curvejp.app.core.CourseStudyFeedback
import com.curvejp.app.core.CourseStudyState
import com.curvejp.app.core.CurveAPIException
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.MainTab
import com.curvejp.app.core.StudyDestination
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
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
    var retryCooldown by remember(level) { mutableIntStateOf(0) }
    var shownAtMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var reviewCompleted by remember(level) { mutableStateOf(false) }

    // Preserved answer & content-issue preview state (cleared only when step.id changes or reload)
    var selectedChoice by remember(level) { mutableStateOf<String?>(null) }
    var reportInput by remember(level) { mutableStateOf<ContentIssueInput?>(null) }

    val session = state?.session
    val step = session?.step
    val feedback = if (step?.kind == "question") step.feedback else null
    val canContinue = when {
        step == null -> false
        step.kind == "card" -> true
        else -> feedback?.correct == true || feedback?.accepted != null
    }
    val isBlocked = busy || retryPayload != null || retryCooldown > 0

    // Countdown timer for HTTP 429 Retry-After enforcement
    LaunchedEffect(retryCooldown) {
        if (retryCooldown > 0) {
            delay(1000)
            retryCooldown = (retryCooldown - 1).coerceAtLeast(0)
        }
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
            if (e is CurveAPIException && e.statusCode == 429) {
                retryCooldown = maxOf(1, e.retryAfterSeconds ?: 5)
            }
        } finally {
            busy = false
        }
    }

    fun submit(payload: JsonObject) {
        if (busy || retryCooldown > 0) return
        busy = true
        failureMsg = ""
        retryPayload = null
        appState.audio.stop()
        val priorMode = session?.mode
        val actionName = payload["action"]?.jsonPrimitive?.content
        scope.launch {
            try {
                val updated: CourseStudyState = appState.api.post(level.endpoint, payload)
                state = updated
                if (updated.session != null) {
                    reviewCompleted = false
                } else if (actionName == "next" && priorMode == "review") {
                    reviewCompleted = true
                }
                if (actionName == "answer") {
                    val submittedStr = payload["answer"]?.jsonPrimitive?.content.orEmpty().take(ContentIssueInput.MAX_LENGTH)
                    reportInput = (reportInput ?: ContentIssueInput()).copy(submitted = submittedStr)
                    shownAtMs = System.currentTimeMillis()
                }
            } catch (e: Exception) {
                appState.handlePossibleAuthError(e)
                failureMsg = e.message ?: "课程操作暂时无法提交。"
                // Preserve exact payload (including attemptId, answer, elapsedMs) for safe retry
                retryPayload = payload
                if (e is CurveAPIException && e.statusCode == 429) {
                    retryCooldown = maxOf(1, e.retryAfterSeconds ?: 5)
                }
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
    LaunchedEffect(step?.id) {
        shownAtMs = System.currentTimeMillis()
        selectedChoice = null
        reportInput = null
    }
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
                        if (retryCooldown > 0) {
                            Text("请求频率已达上限，请等待 $retryCooldown 秒后再试。", fontSize = 14.sp, color = palette.muted)
                        }
                        retryPayload?.let { r ->
                            CurveSecondaryButton(
                                text = if (retryCooldown > 0) "请等待 $retryCooldown 秒…" else "重试提交",
                                enabled = !busy && retryCooldown == 0,
                                onClick = { submit(r) },
                            )
                        }
                        CurveSecondaryButton(
                            text = "重新加载",
                            enabled = !busy && retryCooldown == 0,
                            onClick = {
                                reportInput = null
                                selectedChoice = null
                                state = null
                                scope.launch { load() }
                            },
                        )
                    }
                }

                if (state?.phase == "locked") {
                    CurvePanel {
                        val lockedMsg = when {
                            level.isMixed -> "正式课程复习暂未开放"
                            level.isTextOnly -> "${level.id} 课程暂未开放"
                            else -> "完成 N5 正式日课后开放 N4"
                        }
                        Text(lockedMsg, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                        CurveSecondaryButton("返回今日", onClick = onExit)
                    }
                }

                if (session != null && step != null) {
                    CurvePanel {
                        val subtitle = if (level.isMixed && step.kind == "question") step.question?.level ?: session.title else session.title
                        Text(
                            subtitle,
                            fontSize = 13.sp,
                            fontWeight = if (level.isMixed) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (level.isMixed) palette.accent else palette.muted,
                        )

                        if (step.kind == "card" && step.card != null) {
                            val card = step.card
                            val useJaTitle = card.kind == "vocabulary" || card.kind == "kanji"
                            Text(
                                card.title,
                                style = if (useJaTitle) CurveType.japanese(if (card.kind == "kanji") 36f else 24f, FontWeight.SemiBold)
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
                                disabled = isBlocked,
                                selectedChoice = selectedChoice,
                                resetKey = step.id,
                                onDraft = { draft ->
                                    val clipped = draft.take(ContentIssueInput.MAX_LENGTH).ifEmpty { null }
                                    val next = (reportInput ?: ContentIssueInput()).copy(draft = clipped)
                                    reportInput = if (next.hasContent) next else null
                                },
                                onAnswer = { ans ->
                                    if (step.question.kind == "choice") {
                                        selectedChoice = ans
                                    }
                                    submitAnswer(session.id, step.id, ans.orEmpty())
                                },
                            )
                        }

                        if (feedback != null && !feedback.correct && feedback.accepted == null) {
                            CurveSecondaryButton(
                                text = "查看参考答案",
                                enabled = !isBlocked,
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
                            val nextLabel = step.advanceLabel(hasNextStep = session.cursor + 1 < session.total)
                            CurvePrimaryButton(
                                text = if (busy) "请稍等…" else nextLabel,
                                enabled = !isBlocked,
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

                        if (step.kind == "card" && step.canDeclareMastered == true) {
                            CurveSecondaryButton(
                                text = "已完全掌握",
                                enabled = !isBlocked,
                                onClick = {
                                    submit(
                                        buildJsonObject {
                                            put("action", "declare")
                                            put("sessionId", session.id)
                                            put("stepId", step.id)
                                        },
                                    )
                                },
                            )
                        }

                        HorizontalDivider(color = palette.line)

                        ReportContentIssueSection(
                            appState = appState,
                            location = ContentIssueLocation.Formal(level.id, session.id, step.id),
                            busy = busy,
                            input = reportInput,
                        )
                    }
                }

                val loaded = state
                if (loaded != null && session == null && loaded.phase != "locked") {
                    CurvePanel {
                        Text(
                            if (reviewCompleted) "本轮复习完成" else "到期复习",
                            fontSize = 19.sp,
                            fontWeight = FontWeight.Bold,
                            color = palette.ink,
                        )
                        if (level.isMixed) {
                            if (loaded.due > 0) {
                                CurvePrimaryButton(
                                    text = if (busy) "请稍等…" else "开始复习 · ${loaded.due} 项",
                                    enabled = !isBlocked,
                                    onClick = { submit(buildJsonObject { put("action", "review") }) },
                                )
                                val out = loaded.outstandingDue ?: 0
                                if (out > loaded.due) {
                                    Text("另有 ${out - loaded.due} 项到期，将在后续每日计划中继续安排。", fontSize = 14.sp, color = palette.muted)
                                }
                            } else {
                                Text(
                                    if ((loaded.outstandingDue ?: 0) > 0) "还有 ${loaded.outstandingDue} 项到期，将在后续每日计划中继续安排。"
                                    else "当前没有待安排的到期复习。",
                                    fontSize = 14.sp,
                                    color = palette.muted,
                                )
                            }
                            if (loaded.extraReviewAvailable == true) {
                                CurveSecondaryButton(
                                    text = if (busy) "请稍等…" else "再练一组",
                                    enabled = !isBlocked,
                                    onClick = { submit(buildJsonObject { put("action", "extra-review") }) },
                                )
                            }
                            if ((loaded.lowImportanceDue ?: 0) > 0) {
                                Text("含 ${loaded.lowImportanceDue} 项低优先内容。", fontSize = 13.sp, color = palette.muted)
                            }
                            if (reviewCompleted) {
                                OutsideInputReminder(onOpenMedia = {
                                    onExit()
                                    appState.selectedTab = MainTab.MEDIA
                                })
                            }
                        } else {
                            CurvePrimaryButton("查看今日复习", onClick = {
                                appState.openStudy(StudyDestination.CourseStudy(CourseLevel.REVIEW))
                            })
                        }
                    }

                    if (!level.isMixed) {
                        CourseModuleCatalog(
                            state = loaded,
                            advanced = level.isAdvanced,
                            disabled = isBlocked,
                            onOpenElectiveSettings = {
                                onExit()
                                appState.selectedTab = MainTab.SETTINGS
                            },
                            onStart = { lessonId ->
                                submit(buildJsonObject { put("action", "start"); put("lessonId", lessonId) })
                            },
                        )
                    }

                    if (level.isTextOnly) {
                        CurveMinimalButton("课程来源与许可", onClick = {
                            appState.openStudy(StudyDestination.About)
                        })
                    }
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
        "kanji" -> "汉字・读音"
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
            if (card.kind == "kanji") {
                Text("例词", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
            }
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
    selectedChoice: String?,
    resetKey: String,
    onDraft: (String) -> Unit,
    onAnswer: (String?) -> Unit,
) {
    val palette = LocalCurvePalette.current
    var clipsExpanded by remember(resetKey) { mutableStateOf(false) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!question.hint.isNullOrEmpty()) {
            Text(question.hint, fontSize = 14.sp, color = palette.muted)
        }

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
                val isLast = selectedChoice == opt
                CurveSecondaryButton(
                    text = if (isLast) "$opt（上次选择）" else opt,
                    tinted = isLast,
                    enabled = !disabled,
                    onClick = { onAnswer(opt) },
                )
            }
            CurveMinimalButton("不知道", enabled = !disabled, onClick = { onAnswer(null) })
        } else {
            Text(question.prompt, style = CurveType.japanese(17f, lineHeightMultiplier = 1.6f), color = palette.ink)
            val inst = when {
                question.inputFormat == "letter-order" -> "按题面顺序键入片段字母"
                question.kind == "reading" -> "键入读音（假名或罗马字）"
                else -> "键入答案"
            }
            CurveAnswerForm(
                instruction = inst,
                busy = disabled,
                showInputGuide = question.kind == "reading",
                inputFormat = question.inputFormat,
                allowClear = true,
                resetKey = resetKey,
                onDraft = onDraft,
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
    advanced: Boolean,
    disabled: Boolean,
    onOpenElectiveSettings: () -> Unit,
    onStart: (String) -> Unit,
) {
    val palette = LocalCurvePalette.current
    val coreModules = state.modules.filter { it.elective != true }
    val totalLessons = coreModules.sumOf { it.lessons.size }
    val completedLessons = coreModules.sumOf { m -> m.lessons.count { it.status == "done" } }
    val quota = state.newStudy
    val hasNewItems = quota == null || quota.nextLessonSize <= quota.remaining
    val hasTime = quota?.timeAvailable != false
    val continuing = quota?.continuing == true

    CurvePanel {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("课程目录", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = palette.ink)
            if (advanced) {
                Text(
                    "选修词汇设置",
                    fontSize = 13.sp,
                    color = palette.accent,
                    textDecoration = TextDecoration.Underline,
                    modifier = Modifier.clickable(onClick = onOpenElectiveSettings),
                )
            }
        }
        Text("${if (advanced) "核心课已完成" else "已完成"} $completedLessons / $totalLessons 课", fontSize = 14.sp, color = palette.muted)

        if (quota != null && !hasNewItems) {
            Text(
                "今日还能安排 ${quota.remaining} 项新学，这课需要 ${quota.nextLessonSize} 项，明天可以继续。",
                fontSize = 14.sp,
                color = palette.muted,
            )
        }

        if (!hasTime) {
            Text("今天的学习时间已安排，明天可以开始新课。", fontSize = 14.sp, color = palette.muted)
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
                                text = "${if (continuing) "继续" else "开始"}「${lesson.title}」",
                                enabled = !disabled && hasNewItems && hasTime,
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
