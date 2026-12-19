package com.curvejp.app.ui

import android.content.Context
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.KanaChart
import com.curvejp.app.core.KanaChartEntry
import com.curvejp.app.core.KanaChartRow
import com.curvejp.app.core.KanaQuestion
import com.curvejp.app.core.KanaReadingFocus
import com.curvejp.app.core.KanaStudyFeedback
import com.curvejp.app.core.KanaStudyResult
import com.curvejp.app.core.KanaStudyState
import com.curvejp.app.core.KanaTypingHelper
import com.curvejp.app.core.MainTab
import com.curvejp.app.core.NasalBoundaryHelper
import com.curvejp.app.core.RomajiConverter
import com.curvejp.app.core.StudyDestination
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.FileOutputStream

private data class ActiveKanaFeedback(
    val question: KanaQuestion,
    val position: Int,
    val result: KanaStudyFeedback,
    val raw: String?,
)

@Composable
fun KanaStudyScreen(
    appState: CurveAppState,
    initialState: KanaStudyState,
    katakana: Boolean,
    onExit: () -> Unit,
) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var state by remember { mutableStateOf(initialState) }
    var feedback by remember { mutableStateOf<ActiveKanaFeedback?>(null) }
    var pending by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf("") }
    var shownAtMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val initialMode = remember { initialState.lesson?.mode }

    val question = feedback?.question ?: state.lesson?.question
    val position = feedback?.position ?: state.lesson?.position ?: 1
    val exitResult = if (initialMode == "exit") state.exitResult else null
    val isInlineTypedFeedback = feedback != null &&
        feedback?.question?.kind in listOf("read", "listen", "word", "exit")
    val nextActionLabel = when {
        state.lesson?.question != null -> "下一题"
        exitResult != null -> "查看结果"
        else -> "查看小结"
    }
    val offerStarterChoice = !katakana &&
        exitResult?.passed == true &&
        state.kanaBudget?.exhausted == true &&
        state.starterEnabled

    val title = when {
        question != null -> when {
            question.reviewPreview == true -> "复习回顾"
            question.kind == "learn" -> "新学"
            question.kind == "read" -> "认读"
            question.kind == "listen" -> "听辨"
            question.kind == "contrast" -> "辨音"
            question.kind == "word" -> if (katakana) "外来词拼读" else "假名拼读"
            question.kind == "exit" -> if (katakana) "片假名入门验证" else "平假名阶段测试"
            else -> "学习"
        }
        exitResult != null -> if (katakana) "入门验证结果" else "阶段测试结果"
        else -> "学习小结"
    }

    LaunchedEffect(question?.id) {
        shownAtMs = System.currentTimeMillis()
    }

    // Only contrast choice auto-advances on correct; typed questions wait inline for manual tap.
    LaunchedEffect(feedback) {
        val fb = feedback ?: return@LaunchedEffect
        if (fb.result.correct && fb.question.kind == "contrast") {
            delay(1000)
            feedback = null
        }
    }

    DisposableEffect(Unit) {
        onDispose { appState.audio.stop() }
    }

    fun submitAnswer(rawAnswer: String?) {
        val q = question ?: return
        if (pending || feedback != null) return
        pending = true
        errorMessage = ""
        appState.audio.stop()
        val elapsed = (System.currentTimeMillis() - shownAtMs).coerceIn(0L, 86_400_000L)
        val payload = buildJsonObject {
            put("action", "answer")
            put("questionId", q.id)
            put("responseMs", elapsed)
            if (rawAnswer != null) put("answer", rawAnswer)
        }
        scope.launch {
            try {
                val res: KanaStudyResult = appState.api.post(if (katakana) "/katakana" else "/study", payload)
                if (res.feedback != null) {
                    feedback = ActiveKanaFeedback(q, position, res.feedback, rawAnswer?.trim())
                }
                state = res.state
            } catch (e: Exception) {
                appState.handlePossibleAuthError(e)
                errorMessage = e.message ?: "提交失败，请重试。"
            } finally {
                pending = false
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar(
            exitTitle = "退出",
            title = title,
            trailingText = if (question?.kind == "exit") "$position / ${state.lesson?.total ?: exitResult?.total ?: 20}" else null,
            disabled = pending,
            onExit = onExit,
        )

        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                when {
                    question != null -> {
                        if (question.kind == "exit" && position == 1) {
                            Text("20 题答对 18 题即可通过。", fontSize = 14.sp, color = palette.muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                        }
                        if (feedback != null && !isInlineTypedFeedback) {
                            KanaFeedbackCard(appState, feedback!!) {
                                appState.audio.stop()
                                feedback = null
                            }
                        } else {
                            KanaQuestionBody(
                                appState = appState,
                                q = question,
                                katakana = katakana,
                                busy = pending,
                                inlineFeedback = if (isInlineTypedFeedback) feedback else null,
                                continueLabel = nextActionLabel,
                                onContinue = {
                                    appState.audio.stop()
                                    feedback = null
                                },
                                onAnswer = ::submitAnswer,
                            )
                        }
                        if (errorMessage.isNotEmpty()) {
                            Text(errorMessage, fontSize = 14.sp, color = palette.incorrect)
                        }
                    }
                    exitResult != null -> {
                        CurvePanel {
                            Text(
                                "${if (exitResult.passed) "已通过" else "本次未通过"}${if (katakana) "片假名入门验证" else "阶段测试"}",
                                fontSize = 20.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (exitResult.passed) palette.correct else palette.ink,
                            )
                            CurveMetricTile("读对", "${exitResult.correct} / ${exitResult.total}", Modifier.fillMaxWidth())
                            if (offerStarterChoice) {
                                Text("今天练到这里，也可以现在去开始起步课第 1 课。", fontSize = 14.sp, color = palette.muted)
                                CurvePrimaryButton("今天先到这里", onClick = onExit)
                                CurveSecondaryButton("去开始第 1 课", onClick = {
                                    appState.openStudy(StudyDestination.StarterLesson)
                                })
                            } else {
                                CurvePrimaryButton(if (katakana) "返回片假名" else "返回今日", onClick = onExit)
                            }
                        }
                    }
                    else -> {
                        CurvePanel {
                            Text("这一节已完成", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                            Text("作答已保存。可以在进度页查看认读和听辨的掌握量。", fontSize = 15.sp, color = palette.muted)
                            CurvePrimaryButton(if (katakana) "返回片假名" else "返回今日", onClick = onExit)
                            if (!katakana) {
                                CurveSecondaryButton("看看日语影视推荐", onClick = {
                                    onExit()
                                    appState.selectedTab = MainTab.MEDIA
                                })
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun KanaQuestionBody(
    appState: CurveAppState,
    q: KanaQuestion,
    katakana: Boolean,
    busy: Boolean,
    inlineFeedback: ActiveKanaFeedback?,
    continueLabel: String,
    onContinue: () -> Unit,
    onAnswer: (String?) -> Unit,
) {
    val palette = LocalCurvePalette.current
    when (q.kind) {
        "learn" -> {
            if (q.sokuon != null) {
                val sokuon = q.sokuon
                CurvePanel {
                    Text(sokuon.titleText, fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                    sokuon.paragraphTexts.forEach { p ->
                        Text(p, fontSize = 15.sp, color = palette.ink, lineHeight = 23.sp)
                    }
                    HorizontalDivider(color = palette.line)
                    sokuon.examples.forEach { ex ->
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(ex.text, style = CurveType.japanese(20f, FontWeight.Medium), color = palette.ink)
                                Text(ex.meaning, fontSize = 14.sp, color = palette.muted)
                            }
                            Text(ex.kana, style = CurveType.japanese(15f), color = palette.accent)
                            CurveAudioControls(appState.audio, listOf(ex.audio), label = "播放 ${ex.kana}")
                        }
                    }
                }
                CurvePrimaryButton(if (busy) "请稍等…" else "开始辨音", enabled = !busy, onClick = { onAnswer(null) })
            } else {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    if (q.pairedKana != null) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("片假名", fontSize = 13.sp, color = palette.muted)
                                Text(q.prompt.orEmpty(), style = CurveType.textbookKana(88f), color = palette.ink)
                            }
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("平假名", fontSize = 13.sp, color = palette.muted)
                                Text(q.pairedKana, style = CurveType.textbookKana(88f), color = palette.ink)
                            }
                        }
                    } else if (q.prompt != null) {
                        Text(q.prompt, style = CurveType.textbookKana(104f), color = palette.ink)
                    }
                    if (q.reading != null) {
                        val inputKey = KanaTypingHelper.inputKey(q.prompt)
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                if (inputKey != null) "读音 ${q.reading}" else q.reading,
                                fontSize = 20.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = palette.accent,
                            )
                            if (inputKey != null) {
                                Text("键入 $inputKey", fontSize = 14.sp, color = palette.muted)
                            }
                        }
                    }
                    if (q.audio != null) {
                        CurveAudioControls(appState.audio, listOf(q.audio), label = "播放")
                    }
                    if (q.readingFocus != null) {
                        ReadingFocusCard(appState, q.readingFocus)
                    }
                    val hint = if (q.readingFocus == null) q.hint else null
                    if (q.origin != null || hint != null) {
                        CurvePanel {
                            if (q.origin != null) DetailRow("字源", q.origin)
                            if (hint != null) DetailRow(if (q.pairedKana != null) "认读提示" else "发音提示", hint)
                        }
                    }
                    if (q.prompt == "あ") {
                        Text(
                            "普通的「あ」键入 a。字形较小的「ぁ」键入 xa 或 la（开头是小写 L）。",
                            fontSize = 13.sp,
                            color = palette.muted,
                            textAlign = TextAlign.Center,
                        )
                    }
                    if (q.audio != null) {
                        Text("听一遍，再跟读两遍。", fontSize = 14.sp, color = palette.muted)
                    }
                    CurvePrimaryButton(if (busy) "请稍等…" else "下一个", enabled = !busy, onClick = { onAnswer(null) })
                }
            }
        }
        "contrast" -> {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                if (q.audio != null) {
                    CurveAudioControls(appState.audio, listOf(q.audio), autoPlay = true)
                }
                Text("听到的是哪一个？", fontSize = 16.sp, color = palette.muted)
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    (q.options ?: emptyList()).forEach { opt ->
                        CurveSecondaryButton(
                            text = opt,
                            enabled = !busy,
                            onClick = { onAnswer(opt) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                CurveMinimalButton("不知道", enabled = !busy, onClick = { onAnswer(null) })
            }
        }
        else -> {
            val listening = q.kind == "listen"
            val loanword = if (katakana && q.kind == "word") q.prompt.orEmpty() else ""
            val instruction = when (q.kind) {
                "listen" -> if (katakana) "建议键入听到的片假名，也可键入罗马字" else "键入听到的假名"
                "read" -> "键入这个假名单独读时的读音"
                "word" -> if (katakana) "键入这个外来词的读音" else "键入这些假名连起来的读音"
                else -> "键入读音"
            }
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                if (listening) {
                    if (q.audio != null) CurveAudioControls(appState.audio, listOf(q.audio), autoPlay = inlineFeedback == null)
                } else if (q.prompt != null) {
                    if (q.kind == "read") {
                        Text(q.prompt, style = CurveType.textbookKana(98f), color = palette.ink)
                    } else {
                        Text(q.prompt, style = CurveType.japanese(40f), color = palette.ink, textAlign = TextAlign.Center)
                    }
                }
                if (q.kind == "word" && q.meaning != null) {
                    Text(q.meaning, fontSize = 15.sp, color = palette.muted)
                }
                if (loanword.contains("ー")) {
                    Text("「ー」把前一拍的元音延长一拍。", fontSize = 13.sp, color = palette.muted)
                }
                if (loanword.contains("ッ")) {
                    Text("小「ッ」占一拍。用罗马字输入时，通常把后面的辅音键按两次。", fontSize = 13.sp, color = palette.muted)
                }
                if (Regex("[ァィゥェォャュョヮ]").containsMatchIn(loanword)) {
                    Text("小假名和前面的字合起来读，合起来占一拍。", fontSize = 13.sp, color = palette.muted)
                }
                val nasalNote = if (inlineFeedback?.result?.correct == true) {
                    NasalBoundaryHelper.nasalFeedback(inlineFeedback.raw, listOf(inlineFeedback.result.answer))
                } else ""
                CurveAnswerForm(
                    instruction = instruction,
                    busy = busy,
                    script = if (katakana) RomajiConverter.Script.KATAKANA else RomajiConverter.Script.HIRAGANA,
                    showInputGuide = q.kind != "exit",
                    resetKey = q.id,
                    inlineResult = inlineFeedback?.let { fb ->
                        CurveInlineAnswerResult(
                            correct = fb.result.correct,
                            submitted = fb.raw.orEmpty(),
                            previewOverride = if (nasalNote.isNotEmpty()) fb.result.answer else null,
                            continueLabel = continueLabel,
                            onContinue = onContinue,
                        )
                    },
                    inlineDetail = inlineFeedback?.let { fb ->
                        { KanaInlineFeedbackDetails(appState, fb, nasalNote) }
                    },
                    onAnswer = onAnswer,
                )
            }
        }
    }
}

@Composable
private fun KanaInlineFeedbackDetails(appState: CurveAppState, fb: ActiveKanaFeedback, nasalNote: String = "") {
    val palette = LocalCurvePalette.current
    CurvePanel {
        Text(
            text = when {
                nasalNote.isNotEmpty() -> "注意「ん」的读法"
                fb.result.correct -> "✓ 答对了"
                !fb.raw.isNullOrEmpty() -> "✕ 读音有出入"
                else -> "来看一下答案"
            },
            fontSize = 17.sp,
            fontWeight = FontWeight.Bold,
            color = when {
                nasalNote.isNotEmpty() -> palette.ink
                fb.result.correct -> palette.correct
                else -> palette.incorrect
            },
        )
        if (nasalNote.isNotEmpty()) {
            Text(nasalNote, fontSize = 15.sp, color = palette.ink, lineHeight = 22.sp)
        }

        if (!fb.result.correct && !fb.raw.isNullOrEmpty()) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("你的答案", fontSize = 14.sp, color = palette.muted, modifier = Modifier.width(68.dp))
                AnswerDiffText(fb.raw, fb.result.answer)
            }
        }

        if (!fb.result.correct) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("正确答案", fontSize = 14.sp, color = palette.muted, modifier = Modifier.width(68.dp))
                if (!fb.raw.isNullOrEmpty()) {
                    AnswerDiffText(fb.result.answer, fb.raw)
                } else {
                    Text(fb.result.answer, style = CurveType.japanese(18f), color = palette.ink)
                }
            }
        }

        if (fb.result.readingFocus != null) {
            ReadingFocusCard(appState, fb.result.readingFocus)
        } else if (!fb.result.correct && fb.result.hint != null) {
            Text(fb.result.hint, fontSize = 15.sp, color = palette.ink)
        }

        if (!fb.result.correct && fb.result.audio != null) {
            CurveAudioControls(appState.audio, listOf(fb.result.audio), autoPlay = true)
        }
    }
}

@Composable
private fun KanaFeedbackCard(appState: CurveAppState, fb: ActiveKanaFeedback, onContinue: () -> Unit) {
    val palette = LocalCurvePalette.current
    CurvePanel {
        Text(
            text = when {
                fb.result.correct -> "✓ 答对了"
                !fb.raw.isNullOrEmpty() -> "✕ 读音有出入"
                else -> "来看一下答案"
            },
            fontSize = 19.sp,
            fontWeight = FontWeight.Bold,
            color = if (fb.result.correct) palette.correct else palette.incorrect,
        )

        if (!fb.result.correct && !fb.raw.isNullOrEmpty()) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("你的答案", fontSize = 14.sp, color = palette.muted, modifier = Modifier.width(68.dp))
                AnswerDiffText(fb.raw, fb.result.answer)
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("正确答案", fontSize = 14.sp, color = palette.muted, modifier = Modifier.width(68.dp))
            if (!fb.result.correct && !fb.raw.isNullOrEmpty()) {
                AnswerDiffText(fb.result.answer, fb.raw)
            } else {
                Text(fb.result.answer, style = CurveType.japanese(18f), color = palette.ink)
            }
        }

        if (fb.result.readingFocus != null) {
            ReadingFocusCard(appState, fb.result.readingFocus)
        } else if (!fb.result.correct && fb.result.hint != null) {
            Text(fb.result.hint, fontSize = 15.sp, color = palette.ink)
        }

        if (!fb.result.correct && fb.result.audio != null) {
            CurveAudioControls(appState.audio, listOf(fb.result.audio), autoPlay = true)
        }

        if (!fb.result.correct) {
            CurvePrimaryButton("继续", onClick = onContinue)
        }
    }
}

@Composable
private fun ReadingFocusCard(appState: CurveAppState, focus: KanaReadingFocus) {
    val palette = LocalCurvePalette.current
    CurvePanel {
        Text("重点读音", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
        DetailRow("单独读", "${focus.isolatedReading}。例如 ${focus.word.kana}（${focus.word.romaji}，${focus.word.meaning}）。")
        DetailRow("作助词", "${focus.particleReading}。${focus.role}")
        focus.example?.let { ex ->
            val sub = ex.romaji ?: ex.text.orEmpty()
            DetailRow("例句", "${ex.kana}\n$sub\n${ex.meaning}")
            if (ex.audio != null) CurveAudioControls(appState.audio, listOf(ex.audio), label = "播放例句")
        }
        focus.reminder?.let { Text(it, fontSize = 14.sp, color = palette.muted) }
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    val palette = LocalCurvePalette.current
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, fontSize = 14.sp, color = palette.muted, modifier = Modifier.width(64.dp))
        Text(value, fontSize = 15.sp, color = palette.ink, lineHeight = 22.sp, modifier = Modifier.weight(1f))
    }
}

@Composable
fun KatakanaHomeScreen(appState: CurveAppState, onExit: () -> Unit) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()
    var study by remember { mutableStateOf<KanaStudyState?>(null) }
    var errorMessage by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var starting by remember { mutableStateOf(false) }

    suspend fun load() {
        loading = true
        errorMessage = ""
        try {
            study = appState.api.get("/katakana")
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            errorMessage = e.message ?: "加载失败。"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar("返回今日", "片假名", onExit = onExit)
        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                if (loading && study == null) {
                    CurvePanel { CircularProgressIndicator() }
                } else if (errorMessage.isNotEmpty()) {
                    CurveErrorBanner(errorMessage, "重新加载") { scope.launch { load() } }
                } else if (study != null) {
                    val s = study!!
                    val available = (s.enabled ?: true) && (s.eligible ?: s.katakanaEligible)
                    val graduated = available && s.progress.kanaGraduated
                    Text("片假名", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                    if (available && !graduated) {
                        Text(
                            "认读已验证 ${s.progress.recognitionVerified} / ${s.progress.total}，听辨已验证 ${s.progress.listeningVerified} / ${s.progress.total}",
                            fontSize = 14.sp,
                            color = palette.muted,
                        )
                        KanaPlanCard(
                            study = s,
                            minutes = appState.account?.profile?.minutes ?: 10,
                            katakana = true,
                            busy = starting,
                            onOpenSettings = {
                                onExit()
                                appState.selectedTab = MainTab.SETTINGS
                            },
                            onStart = { mode ->
                                scope.launch {
                                    starting = true
                                    try {
                                        val body = buildJsonObject {
                                            put("action", "start")
                                            mode.apiValue?.let { put("mode", it) }
                                        }
                                        val res: KanaStudyResult = appState.api.post("/katakana", body)
                                        study = res.state
                                        if (res.state.lesson?.question != null && !res.state.progress.kanaGraduated) {
                                            appState.openStudy(StudyDestination.KatakanaLesson(res.state))
                                        }
                                    } catch (e: Exception) {
                                        errorMessage = e.message ?: "启动失败。"
                                    } finally {
                                        starting = false
                                    }
                                }
                            },
                        )
                    } else {
                        CurvePanel {
                            Text(
                                if (graduated) "片假名入门验证已通过。"
                                else if (s.enabled == false) "片假名单元暂未开放。"
                                else "完成起步期课程后可开始学习。",
                                fontSize = 15.sp,
                                color = palette.ink,
                            )
                            CurveSecondaryButton(if (graduated) "查看五十音图" else "返回今日", onClick = {
                                if (graduated) appState.openStudy(StudyDestination.KanaChartStandalone) else onExit()
                            })
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun KanaChartScreen(
    appState: CurveAppState,
    showBackButton: Boolean = false,
    onBack: (() -> Unit)? = null,
) {
    val palette = LocalCurvePalette.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var chart by remember { mutableStateOf<KanaChart?>(null) }
    var errorMessage by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }

    suspend fun load() {
        loading = true
        errorMessage = ""
        try {
            chart = appState.api.get("/kana")
        } catch (e: Exception) {
            errorMessage = e.message ?: "加载五十音图失败。"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        if (showBackButton && onBack != null) {
            StudyTopBar("返回学习", "日语五十音图", onExit = onBack)
        }
        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top,
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("日语五十音图", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                        Text("左为平假名，右为片假名，各自下方标注字源。点击假名播放单音。", fontSize = 13.sp, color = palette.muted)
                    }
                    if (chart != null) {
                        CurveMinimalButton("打印 A4", onClick = { printKanaChartA4(context, chart!!) })
                    }
                }

                if (loading && chart == null) {
                    CurvePanel { CircularProgressIndicator() }
                } else if (errorMessage.isNotEmpty()) {
                    CurveErrorBanner(errorMessage, "重新加载") { scope.launch { load() } }
                } else if (chart != null) {
                    val c = chart!!
                    KanaTableSection("清音", c.basic, appState)
                    KanaTableSection("浊音和半浊音", c.marked, appState)
                    Text("从对应清音加浊点或半浊点，字源栏列出基础字形的来源。", fontSize = 12.sp, color = palette.muted)
                    CurvePanel {
                        Text("拨音", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        Box(modifier = Modifier.width(100.dp)) {
                            KanaChartCell(c.nasal, appState)
                        }
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("* 字源有异说。「ン」一说来自古代鼻音记号。", fontSize = 12.sp, color = palette.muted)
                        Text("「は」作话题助词时读 wa，「へ」作方向助词时读 e。", fontSize = 12.sp, color = palette.muted)
                        Text("标准日语里，「じ／ぢ」同音，「ず／づ」同音。词语按实际拼写输入。", fontSize = 12.sp, color = palette.muted)
                    }
                }
            }
        }
    }
}

@Composable
private fun KanaTableSection(title: String, rows: List<KanaChartRow>, appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val vowels = listOf("a", "i", "u", "e", "o")
    CurvePanel {
        Text(title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("行", fontSize = 11.sp, color = palette.muted, modifier = Modifier.width(22.dp), textAlign = TextAlign.Center)
            vowels.forEach { v ->
                Text(v, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = palette.muted, modifier = Modifier.weight(1f), textAlign = TextAlign.Center)
            }
        }
        rows.forEach { row ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    row.heading.replace("行", ""),
                    style = CurveType.japanese(12f),
                    color = palette.muted,
                    modifier = Modifier.width(22.dp),
                    textAlign = TextAlign.Center,
                )
                for (i in 0 until 5) {
                    val cell = row.cells.getOrNull(i)
                    if (cell != null) {
                        Box(modifier = Modifier.weight(1f)) {
                            KanaChartCell(cell, appState)
                        }
                    } else {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(72.dp)
                                .background(palette.paper.copy(alpha = 0.45f), RoundedCornerShape(8.dp)),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun KanaChartCell(entry: KanaChartEntry, appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val key = "kana:${entry.hiragana}"
    val active = appState.audio.activeKey == key && (appState.audio.isPlaying || appState.audio.isLoading)
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = if (active) palette.accentTint else palette.paper,
        border = BorderStroke(if (active) 1.5.dp else 1.dp, if (active) palette.accent else palette.line),
        modifier = Modifier
            .fillMaxWidth()
            .height(72.dp)
            .clickable { appState.audio.play(entry.audio, rate = 1.0f, key = key) },
    ) {
        Column(
            modifier = Modifier.fillMaxSize().padding(horizontal = 2.dp, vertical = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(entry.hiragana, style = CurveType.textbookKana(17f), color = palette.ink)
                    Text(KanaChartEntry.shortOrigin(entry.hiraganaOrigin), fontSize = 9.sp, color = palette.muted)
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(entry.katakana, style = CurveType.textbookKana(17f), color = palette.ink)
                    Text(KanaChartEntry.shortOrigin(entry.katakanaOrigin), fontSize = 9.sp, color = palette.muted)
                }
            }
            if (entry.inputKey != null) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("读音 ${entry.reading}", fontSize = 8.sp, fontWeight = FontWeight.Medium, color = palette.accent, lineHeight = 10.sp)
                    Text("键入 ${entry.inputKey}", fontSize = 8.sp, color = palette.muted, lineHeight = 10.sp)
                }
            } else {
                Text(entry.reading, fontSize = 10.sp, fontWeight = FontWeight.Medium, color = palette.accent)
            }
        }
    }
}

private fun printKanaChartA4(context: Context, chart: KanaChart) {
    val printManager = context.getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return
    val adapter = object : PrintDocumentAdapter() {
        override fun onLayout(
            oldAttributes: PrintAttributes?,
            newAttributes: PrintAttributes,
            cancellationSignal: CancellationSignal?,
            callback: LayoutResultCallback,
            extras: android.os.Bundle?,
        ) {
            if (cancellationSignal?.isCanceled == true) {
                callback.onLayoutCancelled()
                return
            }
            val info = PrintDocumentInfo.Builder("curve-kana-chart-a4.pdf")
                .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                .setPageCount(1)
                .build()
            callback.onLayoutFinished(info, true)
        }

        override fun onWrite(
            pages: Array<PageRange>,
            destination: ParcelFileDescriptor,
            cancellationSignal: CancellationSignal?,
            callback: WriteResultCallback,
        ) {
            val doc = PdfDocument()
            // A4 Landscape: 842 x 595 pt
            val pageInfo = PdfDocument.PageInfo.Builder(842, 595, 1).create()
            val page = doc.startPage(pageInfo)
            val canvas = page.canvas

            val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 16f; typeface = Typeface.DEFAULT_BOLD }
            val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 11f }
            val smallPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 8f; color = android.graphics.Color.DKGRAY }
            val borderPaint = Paint().apply { style = Paint.Style.STROKE; strokeWidth = 0.6f; color = android.graphics.Color.GRAY }

            canvas.drawText("日语五十音图（左平假名 · 右片假名 · 下方字源）", 26f, 40f, titlePaint)

            fun drawGrid(title: String, rows: List<KanaChartRow>, startX: Float, startY: Float) {
                canvas.drawText(title, startX, startY, titlePaint)
                val cellW = 70f
                val cellH = 42f
                rows.forEachIndexed { rIdx, row ->
                    val y = startY + 12f + rIdx * (cellH + 3f)
                    canvas.drawText(row.heading.replace("行", ""), startX, y + 24f, smallPaint)
                    row.cells.forEachIndexed { cIdx, entry ->
                        if (entry != null) {
                            val x = startX + 18f + cIdx * (cellW + 3f)
                            canvas.drawRect(x, y, x + cellW, y + cellH, borderPaint)
                            canvas.drawText("${entry.hiragana} ${entry.katakana}", x + 12f, y + 17f, textPaint)
                            val readingSuffix = if (entry.inputKey != null) "${entry.reading}/${entry.inputKey}" else entry.reading
                            canvas.drawText(
                                "${KanaChartEntry.shortOrigin(entry.hiraganaOrigin)}/${KanaChartEntry.shortOrigin(entry.katakanaOrigin)} $readingSuffix",
                                x + 6f,
                                y + 34f,
                                smallPaint,
                            )
                        }
                    }
                }
            }

            drawGrid("清音", chart.basic, 26f, 68f)
            drawGrid("浊音和半浊音", chart.marked, 435f, 68f)
            canvas.drawText("拨音：${chart.nasal.hiragana} / ${chart.nasal.katakana} (${chart.nasal.reading})", 435f, 340f, textPaint)
            canvas.drawText("* 字源有异说。「は」作话题助词读 wa，「へ」作方向助词读 e。「じ／ぢ」「ず／づ」同音。", 435f, 366f, smallPaint)

            doc.finishPage(page)
            FileOutputStream(destination.fileDescriptor).use { out ->
                doc.writeTo(out)
            }
            doc.close()
            callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
        }
    }
    val attrs = PrintAttributes.Builder()
        .setMediaSize(PrintAttributes.MediaSize.ISO_A4.asLandscape())
        .build()
    printManager.print("Curve_Kana_Chart", adapter, attrs)
}
