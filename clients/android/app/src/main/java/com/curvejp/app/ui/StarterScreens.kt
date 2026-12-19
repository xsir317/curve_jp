package com.curvejp.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.ContentIssueInput
import com.curvejp.app.core.ContentIssueLocation
import com.curvejp.app.core.CurveAPIException
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.CurveDateFormatter
import com.curvejp.app.core.MainTab
import com.curvejp.app.core.NasalBoundaryHelper
import com.curvejp.app.core.ReplayRecordResponse
import com.curvejp.app.core.StarterConceptResult
import com.curvejp.app.core.StarterConceptState
import com.curvejp.app.core.StarterLesson
import com.curvejp.app.core.StarterReviewFeedback
import com.curvejp.app.core.StarterReviewQuestion
import com.curvejp.app.core.StarterReviewResult
import com.curvejp.app.core.StarterReviewState
import com.curvejp.app.core.StarterState
import com.curvejp.app.core.StudyDestination
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

@Composable
fun StarterLessonScreen(appState: CurveAppState, onExit: () -> Unit) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var state by remember { mutableStateOf<StarterState?>(null) }
    var concepts by remember { mutableStateOf<StarterConceptState?>(null) }
    var busy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf("") }
    var shownAtMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var reportKey by remember { mutableStateOf("") }
    var reportInput by remember { mutableStateOf<ContentIssueInput?>(null) }

    val lesson = state?.lesson
    val stages = listOf(
        "listen" to "先听",
        "read" to "看对话",
        "word" to "单词读音",
        "dictation" to "听写",
        "substitution" to "替换",
        "complete" to "小结",
    )

    suspend fun load() {
        busy = true
        errorMessage = ""
        reportKey = ""
        reportInput = null
        try {
            state = appState.api.get("/starter")
            concepts = runCatching { appState.api.get<StarterConceptState>("/starter-concepts") }.getOrNull()
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            errorMessage = e.message ?: "加载起步课失败。"
        } finally {
            busy = false
        }
    }

    fun submit(payload: JsonObject) {
        if (busy) return
        busy = true
        errorMessage = ""
        appState.audio.stop()
        val actionName = payload["action"]?.jsonPrimitive?.content
        scope.launch {
            try {
                val updated: StarterState = appState.api.post("/starter", payload)
                state = updated
                if (actionName == "answer" && updated.lesson != null) {
                    val key = "${updated.lesson.id}:${updated.lesson.version}"
                    val submittedStr = payload["answer"]?.jsonPrimitive?.content.orEmpty().take(ContentIssueInput.MAX_LENGTH)
                    val base = if (reportKey == key) (reportInput ?: ContentIssueInput()) else ContentIssueInput()
                    reportKey = key
                    reportInput = base.copy(submitted = submittedStr)
                }
                concepts = runCatching { appState.api.get<StarterConceptState>("/starter-concepts") }.getOrNull()
            } catch (e: Exception) {
                appState.handlePossibleAuthError(e)
                errorMessage = e.message ?: "提交失败。"
            } finally {
                busy = false
            }
        }
    }

    LaunchedEffect(Unit) { load() }
    LaunchedEffect(lesson?.version) { shownAtMs = System.currentTimeMillis() }
    LaunchedEffect(lesson?.id, lesson?.step?.kind) {
        reportKey = ""
        reportInput = null
    }
    DisposableEffect(Unit) { onDispose { appState.audio.stop() } }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar(
            exitTitle = "返回今日",
            title = lesson?.title ?: "起步课",
            trailingText = lesson?.let { "${if (it.optional == true) "选修 · " else ""}第 ${it.number} 课" },
            disabled = busy,
            onExit = onExit,
        )

        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                if (errorMessage.isNotEmpty()) {
                    CurveErrorBanner(errorMessage, "重新加载课程") { scope.launch { load() } }
                }
                if (state == null && errorMessage.isEmpty()) {
                    CurvePanel { CircularProgressIndicator() }
                } else if (state != null) {
                    val s = state!!
                    if (!s.eligible) {
                        CurvePanel {
                            Text("完成平假名学习后开放", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                            Text("通过后可学习 ${s.total} 节起步对话，练习单词读音、听写和句型替换。", fontSize = 15.sp, color = palette.muted)
                            CurvePrimaryButton("继续平假名学习", onClick = onExit)
                        }
                    } else if (lesson != null) {
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            stages.forEach { (id, label) ->
                                val active = lesson.step.kind == id || lesson.step.kind == "$id-result"
                                Surface(
                                    shape = CircleShape,
                                    color = if (active) palette.accentTint else Color.Transparent,
                                ) {
                                    Text(
                                        label,
                                        fontSize = 13.sp,
                                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                        color = if (active) palette.accent else palette.muted,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                    )
                                }
                            }
                        }

                        if (lesson.step.kind == "complete") {
                            StarterSummaryCard(appState, s, lesson, concepts, busy, ::submit, onExit)
                        } else {
                            val currentKey = "${lesson.id}:${lesson.version}"
                            StarterStepBody(
                                appState = appState,
                                lesson = lesson,
                                concepts = concepts,
                                busy = busy,
                                shownAtMs = shownAtMs,
                                submitted = if (reportKey == currentKey) reportInput?.submitted else null,
                                onDraft = { draft ->
                                    val clipped = draft.take(ContentIssueInput.MAX_LENGTH).ifEmpty { null }
                                    val base = if (reportKey == currentKey) (reportInput ?: ContentIssueInput()) else ContentIssueInput()
                                    val next = base.copy(draft = clipped)
                                    reportKey = currentKey
                                    reportInput = if (next.hasContent) next else null
                                },
                                onSubmit = ::submit,
                            )
                            CurvePanel {
                                ReportContentIssueSection(
                                    appState = appState,
                                    location = ContentIssueLocation.Starter(lesson.id, lesson.version),
                                    busy = busy,
                                    input = if (reportKey == currentKey) reportInput else null,
                                )
                            }
                        }
                    } else {
                        StarterSummaryCard(appState, s, null, concepts, busy, ::submit, onExit)
                    }
                }
            }
        }
    }
}

@Composable
private fun StarterStepBody(
    appState: CurveAppState,
    lesson: StarterLesson,
    concepts: StarterConceptState?,
    busy: Boolean,
    shownAtMs: Long,
    submitted: String?,
    onDraft: (String) -> Unit,
    onSubmit: (JsonObject) -> Unit,
) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()
    val step = lesson.step

    fun advance() = onSubmit(buildJsonObject {
        put("action", "advance"); put("lessonId", lesson.id); put("version", lesson.version)
    })

    fun reread() = onSubmit(buildJsonObject {
        put("action", "reread"); put("lessonId", lesson.id); put("version", lesson.version)
    })

    fun answer(value: String) {
        val elapsed = (System.currentTimeMillis() - shownAtMs).coerceIn(0L, 86_400_000L)
        onSubmit(buildJsonObject {
            put("action", "answer")
            put("lessonId", lesson.id)
            put("version", lesson.version)
            put("answer", value)
            put("responseMs", elapsed)
        })
    }

    when (step.kind) {
        "listen" -> CurvePanel {
            Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text("先听一遍对话", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                if (step.audioList.isNotEmpty()) {
                    CurveAudioControls(appState.audio, step.audioList, label = "播放对话") {
                        scope.launch {
                            runCatching {
                                appState.api.post<ReplayRecordResponse>(
                                    "/starter-replay",
                                    buildJsonObject {
                                        put("lessonId", lesson.id)
                                        put("audio", buildJsonArray { step.audioList.forEach { add(JsonPrimitive(it)) } })
                                    },
                                )
                            }
                        }
                    }
                }
                CurvePrimaryButton(if (busy) "正在保存…" else "显示对话", enabled = !busy, onClick = ::advance)
            }
        }

        "read" -> {
            CurvePanel {
                Text("对话", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                if (step.showLookupNotice == true) {
                    Text("查看学过的词，会让它更早回到复习里。", fontSize = 13.sp, color = palette.muted)
                }
                step.dialogue.orEmpty().forEachIndexed { idx, line ->
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(line.reading, style = CurveType.japanese(20f), color = palette.ink)
                        Text(line.zh, fontSize = 14.sp, color = palette.muted)
                        if (!line.lookups.isNullOrEmpty()) {
                            Row(
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                line.lookups.forEach { w ->
                                    Surface(
                                        shape = CircleShape,
                                        color = if (w.details != null) palette.accentTint else palette.paper,
                                        border = BorderStroke(1.dp, palette.line),
                                        modifier = Modifier.clickable(enabled = !busy && w.details == null) {
                                            onSubmit(buildJsonObject {
                                                put("action", "lookup")
                                                put("lessonId", lesson.id)
                                                put("version", lesson.version)
                                                put("itemId", w.id)
                                            })
                                        },
                                    ) {
                                        Text(
                                            text = if (w.details != null) "${w.text} (${w.details.reading})" else w.text,
                                            style = CurveType.japanese(14f),
                                            color = palette.ink,
                                            textDecoration = if (!w.readingMastered && w.details == null) TextDecoration.Underline else TextDecoration.None,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                        )
                                    }
                                }
                            }
                            line.lookups.filter { it.details != null }.forEach { w ->
                                val det = w.details!!
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(palette.paper, RoundedCornerShape(8.dp))
                                        .padding(10.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Text("${w.text}（${det.reading}） · ${det.meaning}", fontSize = 13.sp, color = palette.muted)
                                    WordMasteryControl(appState, w.id, det.declaredUntil)
                                }
                            }
                        }
                        CurveAudioControls(appState.audio, listOf(line.audio), label = "播放第 ${idx + 1} 句")
                    }
                    if (idx + 1 < (step.dialogue?.size ?: 0)) HorizontalDivider(color = palette.line)
                }
            }

            if (!step.words.isNullOrEmpty()) {
                CurvePanel {
                    Text("本课单词", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                    step.words.forEach { w ->
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(w.reading, style = CurveType.japanese(18f, FontWeight.Medium), color = palette.ink)
                            Text(w.meaning, fontSize = 14.sp, color = palette.muted)
                            if (w.audio != null) CurveAudioControls(appState.audio, listOf(w.audio), label = "播放 ${w.reading}")
                        }
                    }
                }
            }

            if (!step.patterns.isNullOrEmpty()) {
                CurvePanel {
                    Text("本课句型", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                    step.patterns.forEach { p ->
                        Text(p.pattern, style = CurveType.japanese(17f, FontWeight.Medium), color = palette.ink)
                        Text(p.meaning, fontSize = 14.sp, color = palette.muted)
                    }
                }
            }

            SuggestedConceptsBlock(appState, concepts, lesson.id)

            val label = when (step.resumeAt) {
                "word" -> "开始单词读音"
                "dictation" -> "开始听写"
                "substitution" -> "继续替换练习"
                else -> "继续"
            }
            CurvePrimaryButton(if (busy) "正在保存…" else label, enabled = !busy, onClick = ::advance)
        }

        "word" -> CurvePanel {
            Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(step.prompt.orEmpty(), fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = palette.ink, textAlign = TextAlign.Center)
                if (step.incorrect == true) Text("读音有出入。可以回看对话再试一次。", fontSize = 14.sp, color = palette.incorrect)
                CurveAnswerForm(
                    instruction = "用假名或罗马字写出这个词的读音",
                    busy = busy,
                    resetKey = "${lesson.id}-${lesson.version}",
                    onDraft = onDraft,
                ) { answer(it.orEmpty()) }
                CurveMinimalButton("回看对话", enabled = !busy, onClick = ::reread)
            }
        }

        "word-result" -> CurvePanel {
            val readingsList = listOfNotNull(step.reading) + (step.alternateReadings ?: emptyList())
            val nasalNote = NasalBoundaryHelper.nasalFeedback(submitted, readingsList)
            Text(
                if (nasalNote.isNotEmpty()) "注意「ん」的读法" else "读音正确",
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
                color = if (nasalNote.isNotEmpty()) palette.ink else palette.correct,
            )
            if (nasalNote.isNotEmpty()) Text(nasalNote, fontSize = 15.sp, color = palette.ink)
            Text(step.text.orEmpty(), style = CurveType.japanese(24f, FontWeight.Medium), color = palette.ink)
            val readings = readingsList.joinToString("／")
            Text("读音：$readings", style = CurveType.japanese(16f), color = palette.muted)
            Text("词义：${step.meaning.orEmpty()}", fontSize = 15.sp, color = palette.ink)
            step.audioSingle?.let { CurveAudioControls(appState.audio, listOf(it), label = "播放单词") }
            SuggestedConceptsBlock(appState, concepts, lesson.id)
            CurvePrimaryButton(if (busy) "正在保存…" else if (step.next == "word") "下一个单词" else "开始听写", enabled = !busy, onClick = ::advance)
        }

        "dictation", "substitution" -> {
            val isDictation = step.kind == "dictation"
            CurvePanel {
                Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (!isDictation && step.sourceSentence != null) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = palette.paper,
                            border = BorderStroke(1.dp, palette.line),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("对照原句", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
                                Text(step.sourceSentence.text, style = CurveType.japanese(19f), color = palette.ink)
                            }
                        }
                    }
                    if (!isDictation && !step.patternHint.isNullOrEmpty()) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = palette.paper,
                            border = BorderStroke(1.dp, palette.line),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("句型提示", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
                                Text(step.patternHint, fontSize = 15.sp, color = palette.ink)
                            }
                        }
                    }
                    if (isDictation && step.audioSingle != null) {
                        CurveAudioControls(appState.audio, listOf(step.audioSingle!!), label = "播放听写句", autoPlay = true)
                    } else if (step.zh != null) {
                        Text(step.zh, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = palette.ink, textAlign = TextAlign.Center)
                    }
                    if (step.incorrect == true) {
                        Text(
                            if (isDictation) "听写有出入。可以再听一次或回看对话。"
                            else "${TargetExpressionCopy.TARGET_MISS}请用对话里的句型再试一次。",
                            fontSize = 14.sp,
                            color = if (isDictation) palette.incorrect else palette.ink,
                            textAlign = TextAlign.Center,
                        )
                    }
                    Text("可用汉字、假名或罗马字。用罗马字输入助词时，「は」键入 ha，「を」键入 wo。", fontSize = 13.sp, color = palette.muted, textAlign = TextAlign.Center)
                    CurveAnswerForm(
                        instruction = if (isDictation) "键入听到的句子" else "请用本课对话里的句型写出这句话",
                        busy = busy,
                        allowClear = !isDictation,
                        resetKey = if (isDictation) "${lesson.id}-${lesson.version}" else "${lesson.id}-substitution",
                        onDraft = onDraft,
                    ) { answer(it.orEmpty()) }
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        CurveMinimalButton("回看对话", enabled = !busy, onClick = ::reread)
                        if (!isDictation) {
                            CurveMinimalButton("不知道，查看答案", enabled = !busy, onClick = {
                                onSubmit(buildJsonObject {
                                    put("action", "reveal")
                                    put("lessonId", lesson.id)
                                    put("version", lesson.version)
                                })
                            })
                        }
                    }
                }
            }
        }

        "dictation-result", "substitution-result" -> {
            val isDictation = step.kind == "dictation-result"
            val revealed = !isDictation && step.revealed == true
            val nasalNote = if (!revealed && step.reading != null) {
                NasalBoundaryHelper.nasalFeedback(submitted, listOf(step.reading))
            } else ""
            CurvePanel {
                Text(
                    when {
                        nasalNote.isNotEmpty() -> "注意「ん」的读法"
                        revealed -> "参考答案"
                        isDictation -> "听写正确"
                        else -> "替换练习正确"
                    },
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (nasalNote.isNotEmpty() || revealed) palette.ink else palette.correct,
                )
                if (nasalNote.isNotEmpty()) Text(nasalNote, fontSize = 15.sp, color = palette.ink)
                Text(step.text.orEmpty(), style = CurveType.japanese(22f, FontWeight.Medium), color = palette.ink)
                Text(step.reading.orEmpty(), style = CurveType.japanese(15f), color = palette.muted)
                Text(step.zh.orEmpty(), fontSize = 15.sp, color = palette.ink)
                step.audioSingle?.let { CurveAudioControls(appState.audio, listOf(it), label = "播放句子") }
                CurvePrimaryButton(if (busy) "正在保存…" else if (isDictation) "开始替换练习" else "完成本课", enabled = !busy, onClick = ::advance)
            }
        }
    }
}

@Composable
private fun StarterSummaryCard(
    appState: CurveAppState,
    state: StarterState,
    lesson: StarterLesson?,
    concepts: StarterConceptState?,
    busy: Boolean,
    onSubmit: (JsonObject) -> Unit,
    onExit: () -> Unit,
) {
    val palette = LocalCurvePalette.current
    CurvePanel {
        Text(if (lesson != null) "本课已完成" else "固定对话练习", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = palette.ink)
        if (lesson?.optional != true) {
            Text("核心起步课已完成 ${state.completed} / ${state.total} 课。", fontSize = 14.sp, color = palette.muted)
        }
        if (lesson == null && state.nextLesson?.number == 1) {
            Text("起步对话多用「です・ます」礼貌体。词典里常见的「行く」和对话里的「行きます」是同一个词的两种形式。", fontSize = 15.sp, color = palette.ink)
        }
        lesson?.step?.chineseUsageNotes?.takeIf { it.isNotEmpty() }?.let { notes ->
            Text("中日词义辨析", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            notes.forEach { n ->
                Text("${n.form}（${n.reading}） · ${n.meaning}", style = CurveType.japanese(15f, FontWeight.Medium), color = palette.ink)
                Text(n.hint, fontSize = 14.sp, color = palette.muted)
            }
        }
        lesson?.step?.lessonNotes?.takeIf { it.isNotEmpty() }?.let { notes ->
            Text("本课要点", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            notes.forEach { Text("• $it", fontSize = 14.sp, color = palette.ink) }
        }
        if (lesson != null) SuggestedConceptsBlock(appState, concepts, lesson.id)

        when {
            state.nextLesson != null -> CurvePrimaryButton(
                if (busy) "正在保存…" else "开始第 ${state.nextLesson.number} 课 · ${state.nextLesson.title}",
                enabled = !busy,
                onClick = { onSubmit(buildJsonObject { put("action", "start") }) },
            )
            state.optional != null -> CurvePrimaryButton("进入片假名", onClick = { appState.openStudy(StudyDestination.KatakanaHome) })
            else -> CurvePrimaryButton("返回今日", onClick = onExit)
        }

        state.optional?.let { opt ->
            HorizontalDivider(color = palette.line)
            Text("选修对话练习", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            Text("已完成 ${opt.completed} / ${opt.total} 课。", fontSize = 14.sp, color = palette.muted)
            opt.nextLesson?.let { nextOpt ->
                CurveSecondaryButton(
                    if (busy) "正在开始…" else "选修第 ${nextOpt.number} 课 · ${nextOpt.title}",
                    enabled = !busy,
                    onClick = { onSubmit(buildJsonObject { put("action", "start-optional") }) },
                )
            }
        }

        if (state.completed > 0) {
            CurveSecondaryButton("复习词汇与语法", onClick = { appState.openStudy(StudyDestination.StarterReview()) })
            CurveSecondaryButton("起步概念手册", onClick = { appState.openStudy(StudyDestination.StarterConcepts()) })
        }
    }
}

@Composable
private fun SuggestedConceptsBlock(appState: CurveAppState, concepts: StarterConceptState?, lessonId: String) {
    val suggested = concepts?.concepts?.filter { it.suggested != null && lessonId in it.lessonIds }.orEmpty()
    suggested.forEach { c ->
        CurveSecondaryButton(
            text = "${if (c.suggested == "revisit") "建议回看" else "看看讲解"} · ${c.title}",
            tinted = true,
            onClick = { appState.openStudy(StudyDestination.StarterConcepts(highlightId = c.id)) },
        )
    }
}

@Composable
fun WordMasteryControl(
    appState: CurveAppState,
    wordId: String,
    declaredUntil: String?,
    onDeclared: ((StarterReviewResult) -> Unit)? = null,
) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()
    var expanded by remember(wordId) { mutableStateOf(false) }
    var confirming by remember(wordId) { mutableStateOf(false) }
    var saving by remember(wordId) { mutableStateOf(false) }
    var localNextDue by remember(wordId) { mutableStateOf<String?>(null) }
    var errorMsg by remember(wordId) { mutableStateOf("") }
    val activeUntil = localNextDue ?: declaredUntil

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            (if (expanded) "▾ " else "▸ ") + "掌握设置",
            fontSize = 13.sp,
            color = palette.accent,
            modifier = Modifier.clickable { expanded = !expanded },
        )
        if (expanded) {
            when {
                activeUntil != null -> Text("已声明完全掌握。下次抽查 ${CurveDateFormatter.formatShortDate(activeUntil)}", fontSize = 13.sp, color = palette.muted)
                confirming -> {
                    Text("这个词将退出日常复习，两个月后参加首次抽查。", fontSize = 13.sp, color = palette.ink)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        CurveSecondaryButton(if (saving) "正在保存…" else "确认声明", enabled = !saving, modifier = Modifier.weight(1f), onClick = {
                            scope.launch {
                                saving = true
                                errorMsg = ""
                                try {
                                    val res: StarterReviewResult = appState.api.post(
                                        "/starter-review",
                                        buildJsonObject { put("action", "declare"); put("itemId", wordId) },
                                    )
                                    localNextDue = res.nextDue
                                    confirming = false
                                    onDeclared?.invoke(res)
                                } catch (e: Exception) {
                                    errorMsg = e.message ?: "保存失败。"
                                } finally {
                                    saving = false
                                }
                            }
                        })
                        CurveMinimalButton("取消", enabled = !saving, onClick = { confirming = false })
                    }
                }
                else -> CurveSecondaryButton("已完全掌握", onClick = { confirming = true })
            }
            if (errorMsg.isNotEmpty()) Text(errorMsg, fontSize = 12.sp, color = palette.incorrect)
        }
    }
}

private data class StarterReviewGradedSnapshot(
    val result: StarterReviewResult,
    val question: StarterReviewQuestion?,
    val submittedAnswer: String?,
)

@Composable
fun StarterReviewScreen(appState: CurveAppState, focus: String?, onExit: () -> Unit) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var state by remember { mutableStateOf<StarterReviewState?>(null) }
    var graded by remember { mutableStateOf<StarterReviewGradedSnapshot?>(null) }
    var concepts by remember { mutableStateOf<StarterConceptState?>(null) }
    var busy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf("") }
    var shownAtMs by remember { mutableLongStateOf(System.currentTimeMillis()) }

    val preview = state?.session?.preview
    val question = if (preview == null) state?.session?.question else null
    val feedback = graded?.result?.feedback

    suspend fun load() {
        busy = true
        errorMessage = ""
        try {
            state = if (focus != null) {
                appState.api.post<StarterReviewResult>(
                    "/starter-review",
                    buildJsonObject { put("action", "start"); put("focus", focus); put("grouped", true) },
                ).state
            } else {
                appState.api.get("/starter-review")
            }
            concepts = runCatching { appState.api.get<StarterConceptState>("/starter-concepts") }.getOrNull()
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            errorMessage = e.message ?: "加载复习失败。"
        } finally {
            busy = false
        }
    }

    fun submit(
        payload: JsonObject,
        answeredQuestion: StarterReviewQuestion? = null,
        submittedAnswer: String? = null,
    ) {
        if (busy) return
        busy = true
        errorMessage = ""
        appState.audio.stop()
        scope.launch {
            try {
                val res: StarterReviewResult = appState.api.post("/starter-review", payload)
                if (res.feedback != null) {
                    graded = StarterReviewGradedSnapshot(res, answeredQuestion, submittedAnswer)
                    concepts = runCatching { appState.api.get<StarterConceptState>("/starter-concepts") }.getOrNull()
                } else {
                    state = res.state
                }
            } catch (e: Exception) {
                appState.handlePossibleAuthError(e)
                if (e is CurveAPIException && e.statusCode == 409) {
                    val recovered = runCatching { appState.api.get<StarterReviewState>("/starter-review") }.getOrNull()
                    if (recovered != null) {
                        state = recovered
                        graded = null
                        return@launch
                    }
                }
                errorMessage = e.message ?: "提交失败。"
            } finally {
                busy = false
            }
        }
    }

    LaunchedEffect(focus) { load() }
    LaunchedEffect(question?.id) { shownAtMs = System.currentTimeMillis() }
    DisposableEffect(Unit) { onDispose { appState.audio.stop() } }

    fun questionTitle(kind: String): String = when (kind) {
        "listen" -> "听音辨义"
        "produce" -> "看中文写日语"
        "read" -> "读音"
        "grammar-connection" -> "语法接续"
        "grammar-production" -> "语法产出"
        else -> "复习"
    }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar(
            exitTitle = "返回",
            title = "起步课复习",
            trailingText = state?.session?.let { s -> if (s.preview != null || s.question != null) "第 ${s.position} / ${s.total} 题" else null },
            disabled = busy,
            onExit = onExit,
        )
        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                if (errorMessage.isNotEmpty()) {
                    CurveErrorBanner(errorMessage, "重新加载复习") { scope.launch { load() } }
                }
                if (state == null && errorMessage.isEmpty()) {
                    CurvePanel { CircularProgressIndicator() }
                } else if (graded != null && feedback != null) {
                    val snap = graded!!
                    val q = snap.question
                    val readingsList = listOf(feedback.reading) + (feedback.alternateReadings ?: emptyList())
                    val nasalNote = if (feedback.correct && q?.kind != "listen") {
                        NasalBoundaryHelper.nasalFeedback(snap.submittedAnswer, readingsList)
                    } else ""
                    val missedTarget = !feedback.correct && (q?.kind == "produce" || q?.kind == "grammar-production")
                    val answerDisplay = snap.submittedAnswer?.let { raw ->
                        if (q?.kind == "listen") q.options?.find { it.id == raw }?.label ?: raw else raw
                    }
                    val continueLabel = when {
                        snap.result.state.session?.preview != null -> "下一组"
                        snap.result.state.session?.question != null -> "下一题"
                        else -> "完成本轮"
                    }

                    CurvePanel {
                        if (q != null) {
                            Text(questionTitle(q.kind), fontSize = 13.sp, color = palette.muted)
                            if (q.kind == "listen") {
                                q.audio?.let { CurveAudioControls(appState.audio, listOf(it), label = "重听原音") }
                            } else {
                                val isJa = q.kind == "read" || q.kind == "grammar-connection"
                                q.prompt?.let {
                                    Text(
                                        it,
                                        style = if (isJa) CurveType.japanese(24f, FontWeight.SemiBold)
                                        else androidx.compose.ui.text.TextStyle(fontSize = 20.sp, fontWeight = FontWeight.SemiBold),
                                        color = palette.ink,
                                    )
                                }
                                q.hint?.let {
                                    Text(if (q.kind == "read") "这里指「$it」" else it, fontSize = 14.sp, color = palette.muted)
                                }
                            }
                        }
                        if (answerDisplay != null) {
                            SubmittedAnswerBlock(answer = answerDisplay, isJapanese = q != null && q.kind != "listen")
                        }
                        Text(
                            when {
                                nasalNote.isNotEmpty() -> "注意「ん」的读法"
                                feedback.correct -> "答对了"
                                missedTarget -> "本题目标表达"
                                else -> "这次没有答对"
                            },
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold,
                            color = when {
                                nasalNote.isNotEmpty() || missedTarget -> palette.ink
                                feedback.correct -> palette.correct
                                else -> palette.incorrect
                            },
                        )
                        if (nasalNote.isNotEmpty()) Text(nasalNote, fontSize = 15.sp, color = palette.ink)
                        if (missedTarget) Text(TargetExpressionCopy.TARGET_MISS, fontSize = 15.sp, color = palette.ink)
                        Text(feedback.text, style = CurveType.japanese(22f, FontWeight.Medium), color = palette.ink)
                        Text("读音：${readingsList.joinToString("／")}", style = CurveType.japanese(15f), color = palette.muted)
                        Text("${if (feedback.kind == "grammar") "用法" else "词义"}：${feedback.meaning}", fontSize = 15.sp, color = palette.ink)
                        feedback.nextDue?.let {
                            Text("${if (feedback.declaredUntil != null) "下次抽查" else "下次复习"} ${CurveDateFormatter.formatReviewTime(it)}", fontSize = 13.sp, color = palette.muted)
                        }
                        if (!feedback.correct) {
                            concepts?.concepts?.filter { it.suggested == "revisit" }.orEmpty().forEach { c ->
                                CurveSecondaryButton("建议回看 · ${c.title}", tinted = true, onClick = {
                                    appState.openStudy(StudyDestination.StarterConcepts(highlightId = c.id))
                                })
                            }
                        }
                        CurvePrimaryButton(continueLabel, onClick = {
                            appState.audio.stop()
                            state = snap.result.state
                            graded = null
                        })
                    }

                    feedback.wordId?.let { wid ->
                        CurvePanel {
                            WordMasteryControl(appState, wid, feedback.declaredUntil) { res ->
                                state = res.state
                                graded = snap.copy(
                                    result = snap.result.copy(
                                        state = res.state,
                                        feedback = feedback.copy(nextDue = res.nextDue, declaredUntil = res.nextDue),
                                    ),
                                )
                            }
                        }
                    }
                } else if (preview != null) {
                    CurvePanel {
                        Text("复习回顾", fontSize = 13.sp, color = palette.muted)
                        preview.cards.forEachIndexed { idx, card ->
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(card.text, style = CurveType.japanese(22f, FontWeight.SemiBold), color = palette.ink)
                                if (card.reading != card.text) {
                                    Text(card.reading, style = CurveType.japanese(15f), color = palette.muted)
                                }
                                Text(card.meaning, fontSize = 15.sp, color = palette.ink)
                                card.audio?.let { CurveAudioControls(appState.audio, listOf(it), label = "播放读音") }
                            }
                            if (idx + 1 < preview.cards.size) HorizontalDivider(color = palette.line)
                        }
                        CurvePrimaryButton(
                            if (busy) "请稍等…" else "开始练习",
                            enabled = !busy,
                            onClick = {
                                submit(buildJsonObject { put("action", "continue-preview"); put("previewId", preview.id) })
                            },
                        )
                    }
                } else if (question != null) {
                    fun answerQ(v: String) {
                        val elapsed = (System.currentTimeMillis() - shownAtMs).coerceIn(0L, 86_400_000L)
                        submit(
                            buildJsonObject {
                                put("action", "answer"); put("questionId", question.id); put("answer", v); put("responseMs", elapsed)
                            },
                            answeredQuestion = question,
                            submittedAnswer = v,
                        )
                    }
                    CurvePanel {
                        Text(questionTitle(question.kind), fontSize = 13.sp, color = palette.muted)
                        if (question.kind == "listen") {
                            question.audio?.let { CurveAudioControls(appState.audio, listOf(it), label = "播放单词", autoPlay = true) }
                            Text("听录音，选择对应的中文意思。", fontSize = 15.sp, color = palette.muted)
                            question.options.orEmpty().forEach { opt ->
                                CurveSecondaryButton(opt.label, enabled = !busy, onClick = { answerQ(opt.id) })
                            }
                            CurveMinimalButton("不知道", enabled = !busy, onClick = { answerQ("") })
                        } else {
                            val isJa = question.kind == "read" || question.kind == "grammar-connection"
                            question.prompt?.let {
                                Text(
                                    it,
                                    style = if (isJa) CurveType.japanese(24f, FontWeight.SemiBold)
                                    else androidx.compose.ui.text.TextStyle(fontSize = 20.sp, fontWeight = FontWeight.SemiBold),
                                    color = palette.ink,
                                )
                            }
                            question.hint?.let {
                                Text(if (question.kind == "read") "这里指「$it」" else it, fontSize = 14.sp, color = palette.muted)
                            }
                            if (question.kind == "produce" || question.kind == "grammar-production") {
                                TargetHintText(isReview = true)
                            }
                            val inst = when (question.kind) {
                                "read" -> "用假名或罗马字写出这个词的读音"
                                "produce" -> "写出对应的日语词，可用汉字、假名或罗马字"
                                "grammar-connection" -> "写出变形结果，可用汉字、假名或罗马字"
                                else -> "按提示写出完整的日语句子，可用汉字、假名或罗马字"
                            }
                            CurveAnswerForm(
                                instruction = inst,
                                busy = busy,
                                consonantHint = if (question.kind == "produce") question.consonantHint else null,
                                allowClear = true,
                                resetKey = question.id,
                            ) { answerQ(it.orEmpty()) }
                        }
                    }
                } else if (state != null) {
                    val s = state!!
                    CurvePanel {
                        Text(
                            if (s.session != null) "本轮复习完成" else if (s.due > 0) "待复习 ${s.due} 项" else "暂无待复习内容",
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold,
                            color = palette.ink,
                        )
                        if (s.due > 0) {
                            CurvePrimaryButton(
                                if (busy) "正在准备…" else if (s.session != null) "继续复习（${s.due} 项）" else "开始复习",
                                enabled = !busy,
                                onClick = { submit(buildJsonObject { put("action", "start"); put("grouped", true) }) },
                            )
                        } else {
                            s.nextDue?.let { Text("下次复习 ${CurveDateFormatter.formatReviewTime(it)}", fontSize = 14.sp, color = palette.muted) }
                        }
                        if (s.session != null) {
                            OutsideInputReminder(onOpenMedia = {
                                onExit()
                                appState.selectedTab = MainTab.MEDIA
                            })
                        }
                        CurveSecondaryButton("起步概念手册", onClick = { appState.openStudy(StudyDestination.StarterConcepts()) })
                        CurveSecondaryButton("返回今日", onClick = onExit)
                    }
                }
            }
        }
    }
}

@Composable
fun StarterConceptsScreen(appState: CurveAppState, onExit: () -> Unit) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var state by remember { mutableStateOf<StarterConceptState?>(null) }
    var busy by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf("") }
    var messages by remember { mutableStateOf<Map<String, Pair<String, String>>>(emptyMap()) }

    suspend fun load() {
        loadError = ""
        try {
            state = appState.api.get("/starter-concepts")
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            loadError = e.message ?: "加载起步手册失败。"
        }
    }

    fun submit(id: String, payload: JsonObject) {
        if (busy) return
        busy = true
        messages = messages - id
        scope.launch {
            try {
                val res: StarterConceptResult = appState.api.post("/starter-concepts", payload)
                state = res.state
                val card = res.state.concepts.find { it.id == id }
                val msg = when {
                    res.correct == false -> "incorrect" to "这次没有答对。再看一遍例句，然后试一次。"
                    payload["action"].toString().contains("revisit") -> "success" to "已记录回看。"
                    card?.state == "read" -> "success" to "讲解已读。"
                    else -> "success" to "答对了。请继续下一题。"
                }
                messages = messages + (id to msg)
            } catch (e: Exception) {
                messages = messages + (id to ("error" to (e.message ?: "保存失败。")))
            } finally {
                busy = false
            }
        }
    }

    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar("返回", "起步手册", onExit = onExit)
        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                if (loadError.isNotEmpty()) {
                    CurveErrorBanner(loadError, "重新加载") { scope.launch { load() } }
                } else if (state == null) {
                    CurvePanel { CircularProgressIndicator() }
                } else {
                    val s = state!!
                    if (s.concepts.isEmpty() && s.explanations.isNullOrEmpty() && s.readings.isNullOrEmpty()) {
                        CurvePanel { Text("接触课内例句后，相关讲解会出现在这里。", fontSize = 15.sp, color = palette.muted) }
                    }
                    s.concepts.forEach { concept ->
                        CurvePanel {
                            Text(concept.title, fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                            concept.examples.forEachIndexed { idx, ex ->
                                Text(ex.reading, style = CurveType.japanese(18f), color = palette.ink)
                                Text(ex.zh, fontSize = 14.sp, color = palette.muted)
                                if (ex.audio.isNotEmpty()) CurveAudioControls(appState.audio, listOf(ex.audio), label = "播放第 ${idx + 1} 句")
                            }
                            Text(concept.body, fontSize = 15.sp, color = palette.ink, lineHeight = 23.sp)
                            val chk = concept.check
                            if (chk != null) {
                                HorizontalDivider(color = palette.line)
                                Text(chk.prompt, fontSize = 15.sp, fontWeight = FontWeight.Medium, color = palette.ink)
                                chk.options.forEachIndexed { idx, opt ->
                                    CurveSecondaryButton(opt, enabled = !busy, onClick = {
                                        submit(concept.id, buildJsonObject {
                                            put("action", "answer"); put("id", concept.id); put("checkId", chk.id); put("option", idx)
                                        })
                                    })
                                }
                            } else if (concept.state == "unread") {
                                CurveSecondaryButton("读完了", enabled = !busy, onClick = {
                                    submit(concept.id, buildJsonObject { put("action", "complete"); put("id", concept.id) })
                                })
                            }
                            if (concept.state == "read" && concept.suggested == "revisit") {
                                CurveSecondaryButton("记为已回看", tinted = true, enabled = !busy, onClick = {
                                    submit(concept.id, buildJsonObject { put("action", "revisit"); put("id", concept.id) })
                                })
                            }
                            val msg = messages[concept.id]
                            if (msg != null) {
                                Text(msg.second, fontSize = 14.sp, color = if (msg.first == "success") palette.correct else palette.incorrect)
                            } else if (concept.state == "read") {
                                Text("已读", fontSize = 13.sp, color = palette.muted)
                            }
                        }
                    }

                    if (!s.explanations.isNullOrEmpty()) {
                        CurvePanel {
                            Text("词汇与句型", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                            s.explanations.forEach { item ->
                                Text(item.label, style = CurveType.japanese(16f, FontWeight.Medium), color = palette.ink)
                                Text(item.meaning, fontSize = 14.sp, color = palette.muted)
                            }
                        }
                    }

                    if (!s.readings.isNullOrEmpty()) {
                        CurvePanel {
                            Text("补充阅读", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                            s.readings.forEach { r ->
                                var showTr by remember(r.id) { mutableStateOf(false) }
                                Text(r.title, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                                r.lines.forEach { line ->
                                    Text(line.speaker, fontSize = 12.sp, color = palette.muted)
                                    Text(line.text, style = CurveType.japanese(18f), color = palette.ink)
                                }
                                Text(
                                    (if (showTr) "▾ " else "▸ ") + "查看假名和译文",
                                    fontSize = 14.sp,
                                    color = palette.accent,
                                    modifier = Modifier.clickable { showTr = !showTr },
                                )
                                if (showTr) {
                                    r.lines.forEach { line ->
                                        Text("${line.speaker}：${line.reading}", style = CurveType.japanese(14f), color = palette.ink)
                                        Text(line.zh, fontSize = 13.sp, color = palette.muted)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
