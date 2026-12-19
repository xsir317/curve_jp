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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.curvejp.app.core.ContentIssueInput
import com.curvejp.app.core.ContentIssueLocation
import com.curvejp.app.core.CourseLevel
import com.curvejp.app.core.CurveAPIException
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.CurveDateFormatter
import com.curvejp.app.core.FixedListeningCatalog
import com.curvejp.app.core.FixedListeningPreparationResult
import com.curvejp.app.core.FixedListeningReceiptResponse
import com.curvejp.app.core.FixedListeningTranscript
import com.curvejp.app.core.ForegroundStudyClock
import com.curvejp.app.core.MainTab
import com.curvejp.app.core.N5State
import com.curvejp.app.core.QuestionPromptParser
import com.curvejp.app.core.RegularPracticeState
import com.curvejp.app.core.RegularReadingState
import com.curvejp.app.core.StudyDestination
import com.curvejp.app.theme.CurveDimens
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.net.URLEncoder
import java.util.UUID
import kotlin.math.ceil

@Composable
fun N5StudyScreen(appState: CurveAppState, readingEnabled: Boolean, onExit: () -> Unit) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current

    var state by remember { mutableStateOf<N5State?>(null) }
    var busy by remember { mutableStateOf(false) }
    var failureMsg by remember { mutableStateOf("") }
    var retryPayload by remember { mutableStateOf<JsonObject?>(null) }
    var retryCooldown by remember { mutableIntStateOf(0) }
    val clock = remember { ForegroundStudyClock() }
    var answerCount by remember { mutableIntStateOf(0) }
    var isResumed by remember { mutableStateOf(true) }
    var selectedChoiceId by remember { mutableStateOf<String?>(null) }
    var reportInput by remember { mutableStateOf<ContentIssueInput?>(null) }

    val session = state?.session
    val step = session?.step
    val revealed = step?.feedback?.answer != null
    val canContinue = step?.kind == "learn" || step?.feedback?.correct == true || revealed
    val isBlocked = busy || retryPayload != null || retryCooldown > 0
    val timingKey = "${step?.id.orEmpty()}:$answerCount:$revealed"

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
            state = appState.api.get("/n5-study")
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            failureMsg = e.message ?: "加载 N5 日课失败。"
            if (e is CurveAPIException && e.statusCode == 429) {
                retryCooldown = maxOf(1, e.retryAfterSeconds ?: 5)
            }
        } finally {
            busy = false
        }
    }

    fun submit(payload: JsonObject, submittedDisplay: String? = null) {
        if (busy || retryCooldown > 0) return
        busy = true
        failureMsg = ""
        retryPayload = null
        appState.audio.stop()
        val actionName = payload["action"]?.jsonPrimitive?.content
        scope.launch {
            try {
                val updated: N5State = appState.api.post("/n5-study", payload)
                state = updated
                if (actionName == "answer") {
                    val rawAns = payload["answer"]?.jsonPrimitive?.content.orEmpty()
                    val display = submittedDisplay
                        ?: updated.session?.step?.question?.options?.find { it.id == rawAns }?.label
                        ?: rawAns
                    reportInput = (reportInput ?: ContentIssueInput()).copy(submitted = display.take(ContentIssueInput.MAX_LENGTH))
                    answerCount++
                }
            } catch (e: Exception) {
                appState.handlePossibleAuthError(e)
                failureMsg = e.message ?: "日课暂时无法提交。"
                retryPayload = payload
                if (e is CurveAPIException && e.statusCode == 429) {
                    retryCooldown = maxOf(1, e.retryAfterSeconds ?: 5)
                }
            } finally {
                busy = false
            }
        }
    }

    LaunchedEffect(Unit) { load() }
    LaunchedEffect(step?.id) {
        answerCount = 0
        selectedChoiceId = null
        reportInput = null
    }
    LaunchedEffect(timingKey) {
        clock.reset(active = isResumed && !isBlocked && step != null)
    }
    LaunchedEffect(isResumed, isBlocked, step?.id) {
        clock.setActive(isResumed && !isBlocked && step != null)
    }
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> isResumed = true
                Lifecycle.Event.ON_PAUSE -> isResumed = false
                else -> {}
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            clock.setActive(false)
            appState.audio.stop()
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar(
            exitTitle = "返回今日",
            title = "N5 日课",
            trailingText = session?.let { "${it.completed} / ${it.total} 步 · 约 ${ceil(it.estimatedSeconds / 60.0).toInt()} 分钟" },
            disabled = busy,
            onExit = onExit,
        )
        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                if (state == null && failureMsg.isEmpty()) {
                    CurvePanel { CircularProgressIndicator() }
                }
                if (failureMsg.isNotEmpty()) {
                    CurvePanel {
                        Text(failureMsg, fontSize = 15.sp, color = palette.incorrect)
                        if (retryCooldown > 0) {
                            Text("请求频率已达上限，请等待 $retryCooldown 秒后再试。", fontSize = 14.sp, color = palette.muted)
                        }
                        retryPayload?.let { r ->
                            CurveSecondaryButton(
                                if (retryCooldown > 0) "请等待 $retryCooldown 秒…" else "重试",
                                enabled = !busy && retryCooldown == 0,
                                onClick = { submit(r) },
                            )
                        }
                        CurveSecondaryButton(
                            "重新加载",
                            enabled = !busy && retryCooldown == 0,
                            onClick = {
                                reportInput = null
                                selectedChoiceId = null
                                state = null
                                scope.launch { load() }
                            },
                        )
                    }
                }
                if (state?.phase == "locked") {
                    CurvePanel {
                        Text("完成核心起步课后开放", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                        CurveSecondaryButton("进入起步期", onClick = { appState.openStudy(StudyDestination.StarterLesson) })
                    }
                }
                if (session != null && step != null) {
                    val isQuestionStep = step.question != null
                    val kindLabel = when {
                        step.reviewPreview == true -> "复习回顾"
                        step.kind == "learn" -> "新学"
                        step.kind == "review" -> "复习"
                        else -> "新学练习"
                    }
                    val isJaTitle = QuestionPromptParser.hasJapaneseScript(step.title) || step.reading != null
                    val isSingleKanji = step.title.length == 1 && step.title[0].code in 0x4E00..0x9FFF

                    CurvePanel {
                        Text(kindLabel, fontSize = 13.sp, color = palette.muted)
                        if (!isQuestionStep) {
                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(
                                    step.title,
                                    style = if (isJaTitle) CurveType.japanese(if (isSingleKanji) 40f else 28f, FontWeight.SemiBold)
                                    else androidx.compose.ui.text.TextStyle(fontSize = 24.sp, fontWeight = FontWeight.Bold),
                                    color = palette.ink,
                                )
                                if (step.reading != null && step.reading != step.title) {
                                    Text(step.reading, style = CurveType.japanese(15f), color = palette.muted)
                                }
                            }
                            step.audio?.let { CurveAudioControls(appState.audio, listOf(it), label = "播放读音") }
                            step.meaning?.let { Text(it, fontSize = 16.sp, color = palette.ink) }
                            step.explanation?.let { Text(it, fontSize = 15.sp, color = palette.ink, lineHeight = 23.sp) }
                            step.examples?.takeIf { it.isNotEmpty() }?.let { exs ->
                                HorizontalDivider(color = palette.line)
                                exs.forEach { ex ->
                                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                        Text(ex.text, style = CurveType.japanese(19f), color = palette.ink)
                                        if (ex.reading != ex.text) Text(ex.reading, style = CurveType.japanese(14f), color = palette.muted)
                                        if (ex.translation.isNotEmpty()) Text(ex.translation, fontSize = 14.sp, color = palette.muted)
                                        ex.audio?.let { CurveAudioControls(appState.audio, listOf(it), label = "播放例句") }
                                    }
                                }
                            }
                            if (canContinue) {
                                CurvePrimaryButton(
                                    if (step.startsPractice == true) "开始练习" else "继续",
                                    enabled = !isBlocked,
                                    onClick = {
                                        submit(
                                            buildJsonObject {
                                                put("action", "next")
                                                put("sessionId", session.id)
                                                put("stepId", step.id)
                                                put("foregroundMs", clock.elapsedMs())
                                            },
                                        )
                                    },
                                )
                            }
                        } else {
                            val q = step.question!!
                            val parsed = remember(q.prompt) { QuestionPromptParser.parse(q.prompt) }
                            val inputInstruction = if (parsed.hero != null) parsed.instruction else "键入答案"

                            QuestionPromptHeader(parsed = parsed, hint = q.hint)
                            if (q.targetExpression == true && !canContinue) {
                                TargetHintText(isReview = step.kind == "review")
                            }
                            q.audio?.let { CurveAudioControls(appState.audio, listOf(it), label = "播放录音") }

                            fun answerQ(v: String, displayLabel: String) {
                                val elapsed = clock.elapsedMs()
                                submit(
                                    buildJsonObject {
                                        put("action", "answer")
                                        put("sessionId", session.id)
                                        put("questionId", q.id)
                                        put("attemptId", UUID.randomUUID().toString())
                                        put("answer", v)
                                        put("elapsedMs", elapsed)
                                        put("timing", "foreground")
                                    },
                                    submittedDisplay = displayLabel,
                                )
                            }

                            if (canContinue) {
                                reportInput?.submitted?.let { sub ->
                                    SubmittedAnswerBlock(answer = sub, isJapanese = q.kind == "input")
                                }
                            } else if (q.kind == "input") {
                                CurveAnswerForm(
                                    instruction = inputInstruction,
                                    busy = isBlocked,
                                    consonantHint = q.consonantHint,
                                    allowClear = true,
                                    resetKey = q.id,
                                    onDraft = { draft ->
                                        val clipped = draft.take(ContentIssueInput.MAX_LENGTH).ifEmpty { null }
                                        val next = (reportInput ?: ContentIssueInput()).copy(draft = clipped)
                                        reportInput = if (next.hasContent) next else null
                                    },
                                ) { ans ->
                                    val value = ans.orEmpty()
                                    answerQ(value, value)
                                }
                            } else {
                                if (parsed.hero != null) {
                                    Text(parsed.instruction, fontSize = 15.sp, color = palette.muted)
                                }
                                q.options.orEmpty().forEach { opt ->
                                    val isLast = selectedChoiceId == opt.id
                                    CurveSecondaryButton(
                                        text = if (isLast) "${opt.label}（上次选择）" else opt.label,
                                        tinted = isLast,
                                        enabled = !isBlocked,
                                        onClick = {
                                            selectedChoiceId = opt.id
                                            answerQ(opt.id, opt.label)
                                        },
                                    )
                                }
                                CurveMinimalButton("不知道", enabled = !isBlocked, onClick = {
                                    selectedChoiceId = null
                                    answerQ("", "")
                                })
                            }

                            step.feedback?.let { fb ->
                                AnswerMessageBlock(
                                    target = q.targetExpression == true,
                                    correct = fb.correct,
                                    message = fb.message,
                                    revealed = revealed,
                                )
                                fb.answer?.let {
                                    Text(
                                        "${if (q.targetExpression == true) "本题目标" else "参考答案"} · $it",
                                        style = if (q.kind == "input") CurveType.japanese(17f) else androidx.compose.ui.text.TextStyle(fontSize = 16.sp),
                                        color = palette.ink,
                                    )
                                }
                            }
                        }
                    }

                    // Outside the main card: Mastery confirmation & Content Issue Report
                    CurvePanel {
                        if (step.canDeclareMastered == true) {
                            FormalMasteryDeclarationSection(disabled = isBlocked, resetKey = step.id) {
                                submit(
                                    buildJsonObject {
                                        put("action", "declare")
                                        put("sessionId", session.id)
                                        put("stepId", step.id)
                                        put("foregroundMs", clock.elapsedMs())
                                    },
                                )
                            }
                            HorizontalDivider(color = palette.line)
                        }
                        ReportContentIssueSection(
                            appState = appState,
                            location = ContentIssueLocation.Formal("N5", session.id, step.id),
                            busy = busy,
                            input = reportInput,
                        )
                    }
                }
                if (state != null && (state!!.phase == "ready" || state!!.phase == "done")) {
                    val s = state!!
                    CurvePanel {
                        Text(if (s.phase == "ready") "今天的学习计划" else "今天的日课已结束", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                        s.budgetMinutes?.let {
                            CurveMinimalButton("每日学习时间 $it 分钟", onClick = {
                                onExit(); appState.selectedTab = MainTab.SETTINGS
                            })
                        }
                        s.progress?.let { p ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                CurveMetricTile("已学知识点", "${p.covered} / ${p.total}", Modifier.weight(1f))
                                CurveMetricTile("当前已掌握", "${p.mastered} / ${p.total}", Modifier.weight(1f))
                            }
                        }
                        if (s.remainingNewItems == 0) {
                            Text("今日新学额度已用完，可以继续做已安排的复习。", fontSize = 14.sp, color = palette.muted)
                        }
                        if (s.phase == "ready") {
                            CurvePrimaryButton(if (busy) "请稍等…" else "开始日课", enabled = !isBlocked, onClick = {
                                submit(buildJsonObject { put("action", "start") })
                            })
                        }
                        if (s.phase == "done") {
                            OutsideInputReminder(onOpenMedia = {
                                onExit()
                                appState.selectedTab = MainTab.MEDIA
                            })
                        }
                    }
                }
                if (state != null && state!!.phase != "locked" && state!!.phase != "active") {
                    CurvePanel {
                        CurveSecondaryButton("今日复习", onClick = { appState.openStudy(StudyDestination.CourseStudy(CourseLevel.REVIEW)) })
                        CurveSecondaryButton("固定听读与回放", onClick = { appState.openStudy(StudyDestination.FixedListening) })
                        if (readingEnabled) {
                            CurveSecondaryButton("常规期阅读", onClick = { appState.openStudy(StudyDestination.RegularReading) })
                        }
                    }
                }
            }
        }

        // Pinned bottom exercise action bar above safe area & IME
        if (session != null && step != null && step.question != null) {
            val showReveal = step.feedback?.correct == false && !revealed
            if (showReveal || canContinue) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(palette.paper)
                        .navigationBarsPadding()
                        .imePadding(),
                ) {
                    HorizontalDivider(color = palette.line)
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = CurveDimens.PagePadding, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (showReveal) {
                            CurveSecondaryButton("查看答案", enabled = !isBlocked, onClick = {
                                submit(
                                    buildJsonObject {
                                        put("action", "reveal")
                                        put("sessionId", session.id)
                                        put("stepId", step.id)
                                        put("foregroundMs", clock.elapsedMs())
                                    },
                                )
                            })
                        }
                        if (canContinue) {
                            CurvePrimaryButton(if (step.startsPractice == true) "开始练习" else "继续", enabled = !isBlocked, onClick = {
                                submit(
                                    buildJsonObject {
                                        put("action", "next")
                                        put("sessionId", session.id)
                                        put("stepId", step.id)
                                        put("foregroundMs", clock.elapsedMs())
                                    },
                                )
                            })
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun RegularReadingScreen(appState: CurveAppState, onExit: () -> Unit) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var state by remember { mutableStateOf<RegularReadingState?>(null) }
    var practice by remember { mutableStateOf<RegularPracticeState?>(null) }
    var busy by remember { mutableStateOf(false) }
    var practiceBusy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf("") }
    var showKana by remember { mutableStateOf(false) }
    var productionInput by remember { mutableStateOf("") }
    var followupInput by remember { mutableStateOf("") }

    suspend fun loadPractice(lessonId: String) {
        practice = runCatching { appState.api.get<RegularPracticeState>("/regular-practice?lesson=$lessonId") }.getOrNull()
    }

    suspend fun load() {
        busy = true
        errorMessage = ""
        try {
            val res: RegularReadingState = appState.api.get("/regular-material")
            state = res
            res.lesson?.id?.let { loadPractice(it) }
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            errorMessage = e.message ?: "加载阅读材料失败。"
        } finally {
            busy = false
        }
    }

    fun submitReading(payload: JsonObject) {
        if (busy) return
        busy = true
        errorMessage = ""
        scope.launch {
            try {
                val res: RegularReadingState = appState.api.post("/regular-material", payload)
                state = res
                res.lesson?.id?.let { loadPractice(it) }
            } catch (e: Exception) {
                appState.handlePossibleAuthError(e)
                errorMessage = e.message ?: "操作失败。"
            } finally {
                busy = false
            }
        }
    }

    fun submitPractice(action: String, lessonId: String, input: String) {
        val trimmed = input.trim()
        if (trimmed.isEmpty() || practiceBusy) return
        practiceBusy = true
        errorMessage = ""
        scope.launch {
            try {
                practice = appState.api.post(
                    "/regular-practice",
                    buildJsonObject { put("action", action); put("lessonId", lessonId); put("input", trimmed.take(240)) },
                )
                if (action == "followup") followupInput = "" else productionInput = ""
            } catch (e: Exception) {
                errorMessage = e.message ?: "批改失败，请重试。"
            } finally {
                practiceBusy = false
            }
        }
    }

    LaunchedEffect(Unit) { load() }

    // 3-second polling while preparing
    LaunchedEffect(state?.phase) {
        if (state?.phase == "preparing") {
            repeat(90) {
                delay(3000)
                val res = runCatching { appState.api.get<RegularReadingState>("/regular-material") }.getOrNull()
                if (res != null) {
                    state = res
                    if (res.phase != "preparing") return@LaunchedEffect
                }
            }
            errorMessage = "材料仍在准备。可以刷新状态或稍后回来。"
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar("返回今日", "常规期阅读", disabled = busy, onExit = onExit)
        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                if (state == null && errorMessage.isEmpty()) CurvePanel { CircularProgressIndicator() }
                if (errorMessage.isNotEmpty()) CurveErrorBanner(errorMessage, "重新加载") { scope.launch { load() } }
                val s = state ?: return@CenteredPageColumn
                if (s.phase == "active" && s.lesson != null) {
                    val lesson = s.lesson
                    CurvePanel {
                        Text("材料原文", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        lesson.lines.forEach { Text(it.text, style = CurveType.japanese(20f, lineHeightMultiplier = 1.85f), color = palette.ink) }
                        if (lesson.lines.any { it.text != it.reading }) {
                            Text(
                                (if (showKana) "▾ " else "▸ ") + "查看假名",
                                fontSize = 14.sp,
                                color = palette.accent,
                                modifier = Modifier.clickable { showKana = !showKana },
                            )
                            if (showKana) {
                                lesson.lines.forEach { Text(it.reading, style = CurveType.japanese(15f), color = palette.muted) }
                            }
                        }
                    }

                    val unanswered = lesson.comprehension.indexOfFirst { it.selected == null }
                    val visibleCount = if (unanswered < 0) lesson.comprehension.size else unanswered + 1
                    CurvePanel {
                        Text("理解题", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        for (idx in 0 until visibleCount) {
                            val q = lesson.comprehension[idx]
                            Text("第 ${idx + 1} 题", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
                            Text(q.prompt, fontSize = 16.sp, color = palette.ink)
                            if (q.selected == null) {
                                q.options.forEach { opt ->
                                    CurveSecondaryButton(opt.label, enabled = !busy, onClick = {
                                        submitReading(buildJsonObject {
                                            put("action", "answer"); put("lessonId", lesson.id); put("index", idx); put("optionId", opt.id)
                                        })
                                    })
                                }
                            } else {
                                val correctLabel = q.options.find { it.id == q.correctOption }?.label.orEmpty()
                                Text(
                                    "${if (q.correct == true) "答对了" else "正确答案"} · $correctLabel",
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (q.correct == true) palette.correct else palette.incorrect,
                                )
                            }
                        }
                    }

                    practice?.followup?.let { fu ->
                        CurvePanel {
                            Text("问一下", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                            Text("关于「${fu.topic}」", style = CurveType.japanese(15f), color = palette.muted)
                            if (fu.answer != null) {
                                Text(fu.answer, fontSize = 15.sp, color = palette.ink)
                            } else {
                                CurveTextField(followupInput, { followupInput = it.take(240) }, "输入你的问题", singleLine = false, minLines = 2, enabled = !practiceBusy)
                                CurveSecondaryButton(
                                    if (practiceBusy) "正在查看讲解…" else "提交问题",
                                    enabled = !practiceBusy && followupInput.isNotBlank(),
                                    onClick = { submitPractice("followup", lesson.id, followupInput) },
                                )
                            }
                        }
                    }

                    if (lesson.step == "practice") {
                        CurvePanel {
                            lesson.productionPrompt?.let {
                                Text("试着用日语回答", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                                Text(it, fontSize = 15.sp, color = palette.ink)
                            }
                            practice?.production?.let { prod ->
                                if (prod.step == "reviewed") {
                                    prod.hint?.let { Text(it, fontSize = 15.sp, color = palette.ink) }
                                    prod.reference?.let { Text("参考答案 ${it.text}", style = CurveType.japanese(17f, FontWeight.Medium), color = palette.accent) }
                                    prod.explanation?.let { Text(it, fontSize = 14.sp, color = palette.muted) }
                                } else {
                                    if (prod.step == "revision" && prod.hint != null) Text(prod.hint, fontSize = 15.sp, color = palette.accent)
                                    CurveTextField(
                                        productionInput,
                                        { productionInput = it.take(240) },
                                        if (prod.step == "revision") "修改一次" else "你的日语答案",
                                        singleLine = false,
                                        minLines = 2,
                                        isJapanese = true,
                                        enabled = !practiceBusy,
                                    )
                                    CurveSecondaryButton(
                                        if (practiceBusy) "正在批改…" else if (prod.step == "revision") "提交修改" else "提交答案",
                                        enabled = !practiceBusy && productionInput.isNotBlank(),
                                        onClick = { submitPractice(prod.step, lesson.id, productionInput) },
                                    )
                                }
                            }
                            CurvePrimaryButton("完成阅读", enabled = !busy && !practiceBusy, onClick = {
                                submitReading(buildJsonObject { put("action", "complete"); put("lessonId", lesson.id) })
                            })
                        }
                    }
                } else {
                    CurvePanel {
                        if (s.phase in listOf("idle", "ready", "failed")) {
                            CurveSecondaryButton("先复习词汇和句型", onClick = { appState.openStudy(StudyDestination.StarterReview()) })
                        }
                        when (s.phase) {
                            "preparing" -> Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                                CircularProgressIndicator()
                                Text("正在准备材料。可以稍后回来查看。", fontSize = 15.sp, color = palette.muted)
                            }
                            "ready" -> CurvePrimaryButton("开始阅读", enabled = !busy, onClick = {
                                submitReading(buildJsonObject { put("action", "start") })
                            })
                            else -> Text(
                                when (s.phase) {
                                    "locked" -> "完成起步期课程后开放。"
                                    "unavailable" -> "阅读材料暂不可用。"
                                    "idle" -> "准备好材料后，就可以开始阅读。"
                                    "failed" -> "这次未能准备好材料。请稍等片刻再试。"
                                    "done" -> "今天的阅读已完成。"
                                    else -> s.phase
                                },
                                fontSize = 15.sp,
                                color = palette.ink,
                            )
                        }
                        s.summary?.let { sum ->
                            HorizontalDivider(color = palette.line)
                            Text("今日小结", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                            CurveMetricTile("阅读理解", "${sum.comprehension.correct} / ${sum.comprehension.answered} 题答对", Modifier.fillMaxWidth())
                            if (sum.introduced.isNotEmpty()) Text("今日引入：${sum.introduced.joinToString("、")}", fontSize = 14.sp, color = palette.ink)
                            if (sum.verified.isNotEmpty()) Text("已通过验证：${sum.verified.joinToString("、")}", fontSize = 14.sp, color = palette.ink)
                            if (sum.missedReviews.isNotEmpty()) Text("到期复习中答错：${sum.missedReviews.joinToString("、")}", fontSize = 14.sp, color = palette.ink)
                            if (sum.help.isNotEmpty()) Text("求助过：${sum.help.joinToString("、")}", fontSize = 14.sp, color = palette.ink)
                        }
                        if (s.phase == "idle" || s.phase == "failed") {
                            CurvePrimaryButton(if (s.phase == "failed") "重试准备材料" else "准备材料", enabled = !busy, onClick = {
                                submitReading(buildJsonObject { put("action", "prepare") })
                            })
                        }
                        CurveSecondaryButton("固定听读与回放", onClick = { appState.openStudy(StudyDestination.FixedListening) })
                    }
                }
            }
        }
    }
}

@Composable
fun FixedListeningScreen(appState: CurveAppState, onExit: () -> Unit) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var catalog by remember { mutableStateOf<FixedListeningCatalog?>(null) }
    var busy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf("") }

    suspend fun load() {
        errorMessage = ""
        try {
            catalog = appState.api.get("/regular-listening/catalog")
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            errorMessage = e.message ?: "加载固定听力失败。"
        }
    }

    LaunchedEffect(Unit) { load() }
    DisposableEffect(Unit) { onDispose { appState.audio.stop() } }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar("返回", "固定听力", onExit = onExit)
        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                if (errorMessage.isNotEmpty()) CurveErrorBanner(errorMessage, "重新加载") { scope.launch { load() } }
                else if (catalog == null) CurvePanel { CircularProgressIndicator() }
                else {
                    val cat = catalog!!
                    val preps = cat.preparation.orEmpty()
                    val waiting = cat.materials.filter { it.playedAt == null }
                    val replay = cat.materials.filter { it.playedAt != null }.sortedBy { it.playedAt }

                    if (cat.materials.isEmpty() && preps.isEmpty()) {
                        CurvePanel { Text("听力材料会随已学内容开放。", fontSize = 15.sp, color = palette.muted) }
                    }
                    if (preps.isNotEmpty()) {
                        Text("听前预习", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        preps.forEach { card ->
                            var quizzing by remember(card.id) { mutableStateOf(false) }
                            var fb by remember(card.id) { mutableStateOf("") }
                            CurvePanel {
                                if (!quizzing) {
                                    Text(if (card.form == card.reading) card.form else "${card.form}（${card.reading}）", style = CurveType.japanese(19f, FontWeight.SemiBold), color = palette.ink)
                                    Text(card.meaning, fontSize = 15.sp, color = palette.ink)
                                    Text(card.usage, fontSize = 14.sp, color = palette.muted)
                                    CurveSecondaryButton("试着回答", onClick = { quizzing = true })
                                } else {
                                    Text(card.prompt, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                                    card.options.forEachIndexed { idx, opt ->
                                        CurveSecondaryButton(opt, enabled = !busy, onClick = {
                                            scope.launch {
                                                busy = true
                                                try {
                                                    val res: FixedListeningPreparationResult = appState.api.post(
                                                        "/regular-listening/preparation",
                                                        buildJsonObject { put("itemId", card.id); put("optionIndex", idx) },
                                                    )
                                                    if (res.correct) catalog = res.state else fb = "再想一想，也可以回看词义。"
                                                } catch (_: Exception) {
                                                    fb = "暂时无法保存答案，请重试。"
                                                } finally {
                                                    busy = false
                                                }
                                            }
                                        })
                                    }
                                    if (fb.isNotEmpty()) Text(fb, fontSize = 14.sp, color = palette.incorrect)
                                    CurveMinimalButton("回看词义", onClick = { fb = ""; quizzing = false })
                                }
                            }
                        }
                    }

                    fun markPlayed(id: String, playedAt: String) {
                        catalog = cat.copy(materials = cat.materials.map { if (it.id == id) it.copy(playedAt = playedAt) else it })
                    }

                    if (waiting.isNotEmpty()) {
                        Text("待听", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        waiting.forEach { m -> FixedListeningMaterialCard(appState, m) { markPlayed(m.id, it) } }
                    }
                    if (replay.isNotEmpty()) {
                        Text("回放", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        replay.forEach { m -> FixedListeningMaterialCard(appState, m) { markPlayed(m.id, it) } }
                    }
                }
            }
        }
    }
}

@Composable
private fun FixedListeningMaterialCard(
    appState: CurveAppState,
    material: FixedListeningCatalog.Material,
    onPlayed: (String) -> Unit,
) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()
    var transcript by remember(material.version) { mutableStateOf<FixedListeningTranscript?>(null) }
    var busy by remember(material.version) { mutableStateOf(false) }
    var errorMsg by remember(material.version) { mutableStateOf("") }
    var showReading by remember(material.version) { mutableStateOf(false) }

    CurvePanel {
        Text(material.title, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
        material.playedAt?.let { Text("首次听完 ${CurveDateFormatter.formatShortDate(it)}", fontSize = 13.sp, color = palette.muted) }
        CurveAudioControls(appState.audio, listOf(material.audio), label = "播放录音") {
            if (material.playedAt == null && !busy) {
                scope.launch {
                    busy = true
                    errorMsg = ""
                    try {
                        val res: FixedListeningReceiptResponse = appState.api.post(
                            "/regular-listening",
                            buildJsonObject { put("materialId", material.id); put("version", material.version) },
                        )
                        onPlayed(res.playedAt)
                    } catch (_: Exception) {
                        errorMsg = "暂时无法保存播放记录。"
                    } finally {
                        busy = false
                    }
                }
            }
        }
        if (errorMsg.isNotEmpty()) Text(errorMsg, fontSize = 14.sp, color = palette.incorrect)
        if (material.playedAt != null && transcript == null) {
            CurveSecondaryButton(if (material.hasExercises == true) "打开听后自查" else "显示文字", enabled = !busy, onClick = {
                scope.launch {
                    busy = true
                    errorMsg = ""
                    try {
                        val qId = URLEncoder.encode(material.id, "UTF-8")
                        val qVer = URLEncoder.encode(material.version, "UTF-8")
                        transcript = appState.api.get("/regular-listening?materialId=$qId&version=$qVer")
                    } catch (_: Exception) {
                        errorMsg = "暂时无法打开文字，请稍后再试。"
                    } finally {
                        busy = false
                    }
                }
            })
        }
        transcript?.let { tr ->
            HorizontalDivider(color = palette.line)
            tr.exercises?.takeIf { it.isNotEmpty() }?.let { exs ->
                Text("听后自查", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                exs.forEachIndexed { i, ex ->
                    var showAns by remember(i) { mutableStateOf(false) }
                    Text("${i + 1}. ${ex.prompt}", fontSize = 15.sp, color = palette.ink)
                    Text(
                        (if (showAns) "▾ " else "▸ ") + "核对参考答案",
                        fontSize = 13.sp,
                        color = palette.accent,
                        modifier = Modifier.clickable { showAns = !showAns },
                    )
                    if (showAns) Text(ex.accepted.joinToString("／"), style = CurveType.japanese(14f), color = palette.accent)
                }
            }
            Text(tr.text, style = CurveType.japanese(18f), color = palette.ink)
            Text(
                (if (showReading) "▾ " else "▸ ") + "查看假名和译文",
                fontSize = 14.sp,
                color = palette.accent,
                modifier = Modifier.clickable { showReading = !showReading },
            )
            if (showReading) {
                Text(tr.reading, style = CurveType.japanese(15f), color = palette.ink)
                Text(tr.zh, fontSize = 14.sp, color = palette.muted)
            }
        }
    }
}
