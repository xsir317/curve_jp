package com.curvejp.app.ui

import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.AnswerDiffSegment
import com.curvejp.app.core.AudioPlayerManager
import com.curvejp.app.core.ContentIssueInput
import com.curvejp.app.core.ContentIssueLocation
import com.curvejp.app.core.ContentIssueResponse
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.NasalBoundaryHelper
import com.curvejp.app.core.ParsedQuestionPrompt
import com.curvejp.app.core.QuestionPromptParser
import com.curvejp.app.core.RomajiConverter
import com.curvejp.app.theme.CurveDimens
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Composable
fun CurvePanel(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val palette = LocalCurvePalette.current
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(CurveDimens.CardRadius),
        color = palette.surface,
        border = BorderStroke(1.dp, palette.line),
    ) {
        Column(
            modifier = Modifier.padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content,
        )
    }
}

@Composable
fun CurvePrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val palette = LocalCurvePalette.current
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = CurveDimens.MinTapTarget),
        shape = RoundedCornerShape(CurveDimens.ControlRadius),
        colors = ButtonDefaults.buttonColors(
            containerColor = palette.accent,
            contentColor = palette.accentText,
            disabledContainerColor = palette.accent.copy(alpha = 0.5f),
            disabledContentColor = palette.accentText.copy(alpha = 0.8f),
        ),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Text(text, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun CurveSecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    tinted: Boolean = false,
) {
    val palette = LocalCurvePalette.current
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = CurveDimens.MinTapTarget),
        shape = RoundedCornerShape(CurveDimens.ControlRadius),
        border = if (tinted) null else BorderStroke(1.dp, palette.line),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (tinted) palette.accentTint else palette.surface,
            contentColor = if (tinted) palette.accent else palette.ink,
        ),
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
    ) {
        Text(text, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun CurveMinimalButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val palette = LocalCurvePalette.current
    TextButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 44.dp),
        colors = ButtonDefaults.textButtonColors(contentColor = palette.accent),
    ) {
        Text(text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun StudyTopBar(
    exitTitle: String,
    title: String,
    trailingText: String? = null,
    disabled: Boolean = false,
    onExit: () -> Unit,
) {
    val palette = LocalCurvePalette.current
    Column(modifier = Modifier.fillMaxWidth().background(palette.paper)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CurveMinimalButton(text = exitTitle, onClick = onExit, enabled = !disabled)
            Spacer(Modifier.width(4.dp))
            Text(
                text = title,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                color = palette.ink,
                modifier = Modifier.weight(1f),
            )
            if (trailingText != null) {
                Text(
                    text = trailingText,
                    fontSize = 13.sp,
                    color = palette.muted,
                    modifier = Modifier.padding(end = 10.dp),
                )
            }
        }
        HorizontalDivider(color = palette.line)
    }
}

@Composable
fun CurveMetricTile(title: String, value: String, modifier: Modifier = Modifier) {
    val palette = LocalCurvePalette.current
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(CurveDimens.ControlRadius))
            .background(palette.paper)
            .padding(horizontal = 12.dp, vertical = 11.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text(title, fontSize = 13.sp, color = palette.muted)
        Text(value, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
    }
}

@Composable
fun CurveMeter(label: String, value: Int, total: Int, suffix: String = "") {
    val palette = LocalCurvePalette.current
    val ratio = if (total > 0) (value.toFloat() / total.toFloat()).coerceIn(0f, 1f) else 0f
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(label, fontSize = 15.sp, color = palette.ink)
            Text("$value / $total$suffix", fontSize = 14.sp, color = palette.muted)
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(8.dp)
                .clip(CircleShape)
                .background(palette.accentTint),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(ratio)
                    .height(8.dp)
                    .clip(CircleShape)
                    .background(palette.accent),
            )
        }
    }
}

@Composable
fun CurveErrorBanner(
    message: String,
    reloadLabel: String? = null,
    onReload: (() -> Unit)? = null,
) {
    val palette = LocalCurvePalette.current
    CurvePanel {
        Text(message, fontSize = 15.sp, color = palette.incorrect)
        if (reloadLabel != null && onReload != null) {
            CurveSecondaryButton(text = reloadLabel, onClick = onReload)
        }
    }
}

@Composable
fun CurveTextField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    singleLine: Boolean = true,
    minLines: Int = 1,
    isJapanese: Boolean = false,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    val palette = LocalCurvePalette.current
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = enabled,
        singleLine = singleLine,
        minLines = minLines,
        placeholder = { Text(placeholder, color = palette.muted) },
        textStyle = if (isJapanese) CurveType.japanese(18f, lineHeightMultiplier = 1.4f).copy(color = palette.ink)
        else androidx.compose.ui.text.TextStyle(fontSize = 16.sp, color = palette.ink),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        shape = RoundedCornerShape(CurveDimens.ControlRadius),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = palette.paper,
            unfocusedContainerColor = palette.paper,
            focusedBorderColor = palette.accent,
            unfocusedBorderColor = palette.line,
            focusedTextColor = palette.ink,
            unfocusedTextColor = palette.ink,
        ),
        modifier = modifier.fillMaxWidth(),
    )
}

@Composable
fun CurveAudioControls(
    audio: AudioPlayerManager,
    urls: List<String>,
    label: String = "播放",
    autoPlay: Boolean = false,
    onComplete: (() -> Unit)? = null,
) {
    val palette = LocalCurvePalette.current
    val key = remember(urls) { urls.joinToString("|") }
    val isThisActive = audio.activeKey == key
    val normalPlaying = isThisActive && audio.playingMode == "normal" && (audio.isPlaying || audio.isLoading)
    val slowPlaying = isThisActive && audio.playingMode == "slow" && (audio.isPlaying || audio.isLoading)
    val normalLabel = if (autoPlay) "再听一次" else label

    LaunchedEffect(key, autoPlay) {
        if (autoPlay && urls.isNotEmpty()) {
            audio.playSequence(urls = urls, rate = 1.0f, key = key, onComplete = onComplete)
        }
    }

    Column(horizontalAlignment = Alignment.Start, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(
                onClick = { audio.playSequence(urls = urls, rate = 1.0f, key = key, toggle = true, onComplete = onComplete) },
                shape = RoundedCornerShape(CurveDimens.ControlRadius),
                border = null,
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = palette.accentTint,
                    contentColor = palette.accent,
                ),
                modifier = Modifier
                    .heightIn(min = 46.dp)
                    .semantics { contentDescription = if (normalPlaying) "暂停$normalLabel" else normalLabel },
            ) {
                if (normalPlaying && audio.isLoading) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = palette.accent)
                } else {
                    Icon(
                        imageVector = if (normalPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                }
                Spacer(Modifier.width(6.dp))
                Text(if (normalPlaying) "暂停" else normalLabel, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }

            OutlinedButton(
                onClick = { audio.playSequence(urls = urls, rate = 0.75f, key = key, toggle = true, onComplete = onComplete) },
                shape = RoundedCornerShape(CurveDimens.ControlRadius),
                border = BorderStroke(1.dp, palette.line),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = palette.surface,
                    contentColor = palette.ink,
                ),
                modifier = Modifier
                    .heightIn(min = 46.dp)
                    .semantics { contentDescription = if (slowPlaying) "暂停慢速$label" else "慢速$label" },
            ) {
                if (slowPlaying && audio.isLoading) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = palette.ink)
                } else {
                    Icon(
                        imageVector = if (slowPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                }
                Spacer(Modifier.width(4.dp))
                Text(if (slowPlaying) "暂停" else "慢速 0.75×", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        val err = audio.errorMessage
        if (err != null && (isThisActive || audio.activeKey == null)) {
            Text(err, fontSize = 13.sp, color = palette.muted)
        }
    }
}

object TargetExpressionCopy {
    const val TARGET_MISS = "你的作答与本题目标表达不一致。其他说法也可能成立。"
}

@Composable
fun TargetHintText(isReview: Boolean) {
    val palette = LocalCurvePalette.current
    Text(
        text = if (isReview) "请回忆本题要复习的词汇或语法。" else "请用本课所学的词汇或语法作答。",
        fontSize = 13.sp,
        color = palette.muted,
    )
}

@Composable
fun AnswerMessageBlock(target: Boolean, correct: Boolean, message: String, revealed: Boolean) {
    val palette = LocalCurvePalette.current
    if (target && !correct) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                text = "${TargetExpressionCopy.TARGET_MISS}${if (!revealed) "请再试一次。" else ""}",
                fontSize = 15.sp,
                color = palette.ink,
            )
            if (revealed && message.isNotEmpty()) {
                Text(message, fontSize = 15.sp, color = palette.ink)
            }
        }
    } else {
        Text(
            text = message,
            fontSize = 16.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (correct) palette.correct else palette.incorrect,
        )
    }
}

@Composable
fun QuestionPromptHeader(parsed: ParsedQuestionPrompt, hint: String?) {
    val palette = LocalCurvePalette.current
    val combinedSupport = listOfNotNull(parsed.support, hint).filter { it.isNotEmpty() }.joinToString("\n").ifEmpty { null }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (parsed.hero != null) {
            val heroStyle = CurveType.japanese(if (parsed.heroKind == "sentence") 21f else 27f, FontWeight.SemiBold, 1.55f)
            val focus = parsed.focusChar
            if (!focus.isNullOrEmpty() && parsed.hero.contains(focus)) {
                val idx = parsed.hero.indexOf(focus)
                val annotated = buildAnnotatedString {
                    append(parsed.hero.substring(0, idx))
                    withStyle(
                        SpanStyle(
                            color = palette.accent,
                            background = palette.accentTint,
                            textDecoration = TextDecoration.Underline,
                        ),
                    ) {
                        append(focus)
                    }
                    append(parsed.hero.substring(idx + focus.length))
                }
                Text(annotated, style = heroStyle, color = palette.ink)
            } else {
                Text(parsed.hero, style = heroStyle, color = palette.ink)
            }
            if (combinedSupport != null) {
                Text(combinedSupport, fontSize = 14.sp, color = palette.muted, lineHeight = 20.sp)
            }
        } else {
            parsed.instruction.split("\n").forEach { line ->
                val isJa = QuestionPromptParser.hasJapaneseScript(line)
                Text(
                    line,
                    style = if (isJa) CurveType.japanese(20f, FontWeight.Medium, 1.6f)
                    else androidx.compose.ui.text.TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Medium, lineHeight = 24.sp),
                    color = palette.ink,
                )
            }
            if (!hint.isNullOrEmpty()) {
                Text(hint, fontSize = 14.sp, color = palette.muted, lineHeight = 20.sp)
            }
        }
    }
}

@Composable
fun SubmittedAnswerBlock(answer: String, isJapanese: Boolean) {
    val palette = LocalCurvePalette.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(palette.paper)
            .border(1.dp, palette.line, RoundedCornerShape(8.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("你的作答", fontSize = 13.sp, color = palette.muted)
        Text(
            text = answer.ifEmpty { "（未作答）" },
            style = if (isJapanese) CurveType.japanese(17f) else androidx.compose.ui.text.TextStyle(fontSize = 16.sp),
            color = palette.ink,
        )
    }
}

@Composable
fun FormalMasteryDeclarationSection(
    disabled: Boolean,
    resetKey: String,
    onDeclare: () -> Unit,
) {
    val palette = LocalCurvePalette.current
    var expanded by remember(resetKey) { mutableStateOf(false) }
    var confirming by remember(resetKey) { mutableStateOf(false) }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            text = (if (expanded) "▾ " else "▸ ") + "掌握设置",
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium,
            color = palette.accent,
            modifier = Modifier.clickable { expanded = !expanded },
        )
        if (expanded) {
            if (confirming) {
                Text("这个知识点将退出日常复习，两个月后抽查一次。", fontSize = 13.sp, color = palette.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    CurveSecondaryButton(
                        text = "确认声明",
                        enabled = !disabled,
                        modifier = Modifier.weight(1f),
                        onClick = {
                            confirming = false
                            onDeclare()
                        },
                    )
                    CurveMinimalButton("取消", enabled = !disabled, onClick = { confirming = false })
                }
            } else {
                CurveSecondaryButton("已完全掌握", enabled = !disabled, onClick = { confirming = true })
            }
        }
    }
}

data class CurveInlineAnswerResult(
    val correct: Boolean,
    val submitted: String? = null,
    val previewOverride: String? = null,
    val continueLabel: String = "下一题",
    val onContinue: () -> Unit,
)

@Composable
fun CurveAnswerForm(
    instruction: String,
    busy: Boolean,
    script: RomajiConverter.Script = RomajiConverter.Script.HIRAGANA,
    showInputGuide: Boolean = true,
    inputFormat: String? = null,
    consonantHint: String? = null,
    allowClear: Boolean = false,
    resetKey: String = "",
    inlineResult: CurveInlineAnswerResult? = null,
    inlineDetail: (@Composable () -> Unit)? = null,
    onDraft: ((String) -> Unit)? = null,
    onAnswer: (String?) -> Unit,
) {
    val palette = LocalCurvePalette.current
    val context = LocalContext.current
    val focusRequester = remember { FocusRequester() }
    var input by remember(resetKey) { mutableStateOf("") }
    var guideExpanded by remember(resetKey) { mutableStateOf(false) }
    var showConsonantBanner by remember(resetKey) { mutableStateOf(false) }

    LaunchedEffect(consonantHint) {
        if (!consonantHint.isNullOrEmpty()) {
            val prefs = context.getSharedPreferences("curve_prefs", Context.MODE_PRIVATE)
            if (!prefs.getBoolean("curve.consonant-guide.v2.seen", false)) {
                showConsonantBanner = true
                prefs.edit().putBoolean("curve.consonant-guide.v2.seen", true).apply()
            }
        }
    }

    val isLocked = busy || inlineResult != null
    val isLetterOrder = inputFormat == "letter-order"
    val displayedInput = inlineResult?.submitted ?: input
    val preview = remember(displayedInput, script, isLetterOrder, inlineResult?.previewOverride) {
        if (isLetterOrder) "" else if (inlineResult?.previewOverride != null) inlineResult.previewOverride else {
            val converted = RomajiConverter.preview(displayedInput, script)
            if (converted == displayedInput) "" else converted
        }
    }
    val nasalGuideText = remember(input, script, isLetterOrder, inlineResult) {
        if (isLetterOrder || inlineResult != null) null else NasalBoundaryHelper.nasalGuideMessage(input, script)
    }
    val smallA = if (script == RomajiConverter.Script.KATAKANA) "ァ" else "ぁ"
    val smallYa = if (script == RomajiConverter.Script.KATAKANA) "ャ" else "ゃ"
    val smallTsu = if (script == RomajiConverter.Script.KATAKANA) "ッ" else "っ"

    fun submit() {
        val trimmed = input.trim()
        if (trimmed.isNotEmpty() && !isLocked) {
            onAnswer(trimmed)
        }
    }

    val borderColor = when {
        inlineResult == null -> palette.muted.copy(alpha = 0.6f)
        inlineResult.correct -> palette.correct
        else -> palette.incorrect
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(instruction, fontSize = 15.sp, color = palette.muted, textAlign = TextAlign.Center)

        if (!isLetterOrder && showInputGuide && inlineResult == null) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = (if (guideExpanded) "▾ " else "▸ ") + "小假名怎么输入？",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Medium,
                    color = palette.accent,
                    modifier = Modifier
                        .clickable { guideExpanded = !guideExpanded }
                        .padding(vertical = 4.dp),
                )
                if (guideExpanded) {
                    Column(
                        modifier = Modifier.padding(top = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(
                            "用日语输入法的罗马字布局，或直接在答题框键入。单独输入小假名时，先按 x 或小写 l。例如 xa 或 la 输入「$smallA」，xya 或 lya 输入「$smallYa」。",
                            fontSize = 13.sp,
                            color = palette.muted,
                        )
                        Text(
                            "小「$smallTsu」可以用 xtu 或 ltu 输入。在常见词里也可以把后面开头的辅音键按两次。",
                            fontSize = 13.sp,
                            color = palette.muted,
                        )
                        if (script == RomajiConverter.Script.KATAKANA) {
                            Text(
                                "长音符号「ー」可以用 - 输入，例如 su-pa- 输入「スーパー」。",
                                fontSize = 13.sp,
                                color = palette.muted,
                            )
                        }
                    }
                }
            }
        }

        if (!consonantHint.isNullOrEmpty() && showConsonantBanner && inlineResult == null) {
            Text(
                "灰色字母提示罗马字的首字母和后续辅音。请填写完整答案。",
                fontSize = 13.sp,
                color = palette.muted,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        val placeholderStr = when {
            !consonantHint.isNullOrEmpty() -> consonantHint
            isLetterOrder -> "输入字母顺序（如 ACBD）"
            else -> "输入假名或罗马字"
        }

        OutlinedTextField(
            value = displayedInput,
            onValueChange = {
                if (!isLocked) {
                    input = it
                    onDraft?.invoke(it)
                }
            },
            enabled = !isLocked,
            singleLine = true,
            placeholder = {
                Text(
                    placeholderStr,
                    color = palette.muted,
                    modifier = Modifier.fillMaxWidth(),
                    textAlign = TextAlign.Center,
                )
            },
            trailingIcon = if (allowClear && displayedInput.isNotEmpty() && inlineResult == null) {
                {
                    TextButton(
                        onClick = {
                            input = ""
                            onDraft?.invoke("")
                            runCatching { focusRequester.requestFocus() }
                        },
                        enabled = !busy,
                    ) {
                        Text("×", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = palette.muted)
                    }
                }
            } else null,
            textStyle = if (isLetterOrder) {
                androidx.compose.ui.text.TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Medium, color = palette.ink, textAlign = TextAlign.Center)
            } else {
                CurveType.japanese(20f, lineHeightMultiplier = 1.3f).copy(
                    color = palette.ink,
                    textAlign = TextAlign.Center,
                )
            },
            keyboardOptions = KeyboardOptions(
                capitalization = if (isLetterOrder) KeyboardCapitalization.Characters else KeyboardCapitalization.None,
                imeAction = ImeAction.Done,
            ),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            shape = RoundedCornerShape(CurveDimens.ControlRadius),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = palette.paper,
                unfocusedContainerColor = palette.paper,
                disabledContainerColor = palette.paper,
                focusedBorderColor = if (inlineResult != null) borderColor else palette.accent,
                unfocusedBorderColor = borderColor,
                disabledBorderColor = borderColor,
                disabledTextColor = palette.ink,
            ),
            modifier = Modifier
                .fillMaxWidth()
                .focusRequester(focusRequester)
                .then(
                    if (!consonantHint.isNullOrEmpty()) {
                        Modifier.semantics { contentDescription = "灰色字母提示罗马字的首字母和后续辅音。请填写完整答案。" }
                    } else Modifier,
                ),
        )

        if (!isLetterOrder) {
            Text(
                text = preview.ifEmpty { " " },
                style = CurveType.japanese(16f, FontWeight.Medium),
                color = palette.accent,
            )
            if (nasalGuideText != null) {
                Text(
                    text = nasalGuideText,
                    fontSize = 13.sp,
                    color = palette.muted,
                    textAlign = TextAlign.Center,
                )
            }
        }

        if (inlineDetail != null) {
            inlineDetail()
        }

        if (inlineResult != null) {
            CurvePrimaryButton(
                text = inlineResult.continueLabel,
                onClick = inlineResult.onContinue,
            )
        } else {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                CurveSecondaryButton(
                    text = "不知道",
                    onClick = { onAnswer(null) },
                    enabled = !busy,
                    modifier = Modifier.weight(1f),
                )
                CurvePrimaryButton(
                    text = if (busy) "正在确认…" else "确认",
                    onClick = { submit() },
                    enabled = !busy,
                    modifier = Modifier.weight(2f),
                )
            }
        }
    }
}

@Composable
fun ReportContentIssueSection(
    appState: CurveAppState,
    location: ContentIssueLocation,
    busy: Boolean,
    input: ContentIssueInput?,
) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()
    var expanded by remember(location.resetKey) { mutableStateOf(false) }
    var kind by remember(location.resetKey) { mutableStateOf("") }
    var note by remember(location.resetKey) { mutableStateOf("") }
    var status by remember(location.resetKey) { mutableStateOf("idle") }
    var errorMsg by remember(location.resetKey) { mutableStateOf("") }
    val hasInput = input?.hasContent == true

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            text = (if (expanded) "▾ " else "▸ ") + "报告内容问题",
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium,
            color = palette.accent,
            modifier = Modifier.clickable { expanded = !expanded },
        )
        if (expanded) {
            if (status == "saved") {
                Text("已记录。你可以继续学习。", fontSize = 14.sp, color = palette.correct)
            } else {
                Text(
                    "提交时会附带当前内容和判分信息${if (hasInput) "，以及下方显示的本题输入。" else "。"}",
                    fontSize = 13.sp,
                    color = palette.muted,
                )
                if (input != null && input.hasContent) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(palette.paper)
                            .border(1.dp, palette.line, RoundedCornerShape(8.dp))
                            .padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (input.submitted != null) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("已提交答案", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
                                Text(
                                    input.submitted.ifEmpty { "（空白）" },
                                    style = CurveType.japanese(14f),
                                    color = palette.ink,
                                )
                            }
                        }
                        if (input.draft != null) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("输入框里的内容", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
                                Text(input.draft, style = CurveType.japanese(14f), color = palette.ink)
                            }
                        }
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("audio" to "音频或发音", "text" to "文字或答案", "other" to "其他问题").forEach { (k, label) ->
                        val active = kind == k
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = if (active) palette.accentTint else palette.paper,
                            border = BorderStroke(1.dp, if (active) palette.accent else palette.line),
                            modifier = Modifier
                                .weight(1f)
                                .clickable(enabled = !busy && status != "saving") {
                                    kind = k
                                    errorMsg = ""
                                },
                        ) {
                            Text(
                                label,
                                fontSize = 12.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (active) palette.accent else palette.ink,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(vertical = 9.dp, horizontal = 4.dp),
                            )
                        }
                    }
                }
                CurveTextField(
                    value = note,
                    onValueChange = { note = it.take(200) },
                    placeholder = "补充说明（可选，可注明是哪一句或哪个词）",
                    enabled = !busy && status != "saving",
                    singleLine = false,
                    minLines = 2,
                )
                if (errorMsg.isNotEmpty()) {
                    Text(errorMsg, fontSize = 13.sp, color = palette.incorrect)
                }
                CurveSecondaryButton(
                    text = if (status == "saving") "正在提交…" else "提交问题",
                    enabled = !busy && status != "saving",
                    onClick = {
                        if (kind.isEmpty()) {
                            errorMsg = "请先选择问题类型。"
                            return@CurveSecondaryButton
                        }
                        scope.launch {
                            status = "saving"
                            errorMsg = ""
                            try {
                                val body = buildJsonObject {
                                    when (location) {
                                        is ContentIssueLocation.Starter -> {
                                            put("lessonId", location.lessonId)
                                            put("version", location.version)
                                        }
                                        is ContentIssueLocation.Formal -> {
                                            put("scope", location.scope)
                                            put("sessionId", location.sessionId)
                                            put("stepId", location.stepId)
                                        }
                                    }
                                    put("kind", kind)
                                    val trimmed = note.trim()
                                    if (trimmed.isNotEmpty()) put("note", trimmed.take(200))
                                    if (input != null && input.hasContent) {
                                        put("input", buildJsonObject {
                                            input.submitted?.let { put("submitted", it.take(ContentIssueInput.MAX_LENGTH)) }
                                            input.draft?.let { put("draft", it.take(ContentIssueInput.MAX_LENGTH)) }
                                        })
                                    }
                                }
                                appState.api.post<ContentIssueResponse>("/content-issues", body)
                                status = "saved"
                            } catch (e: Exception) {
                                appState.handlePossibleAuthError(e)
                                status = "idle"
                                errorMsg = e.message ?: "这次未能提交，请再试一次。"
                            }
                        }
                    },
                )
            }
        }
    }
}

@Composable
fun OutsideInputReminder(onOpenMedia: () -> Unit) {
    val palette = LocalCurvePalette.current
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            "Curve 帮你记忆和巩固。要听懂、读懂日语，还需要多接触真实日语内容。",
            fontSize = 14.sp,
            color = palette.muted,
        )
        Text(
            "看看日语影视推荐 →",
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
            color = palette.accent,
            textDecoration = TextDecoration.Underline,
            modifier = Modifier.clickable(onClick = onOpenMedia),
        )
    }
}

@Composable
fun AnswerDiffText(value: String, comparedWith: String) {
    val palette = LocalCurvePalette.current
    val seg = remember(value, comparedWith) { AnswerDiffSegment.compute(value, comparedWith) }
    val annotated = buildAnnotatedString {
        append(seg.prefix)
        if (seg.difference.isNotEmpty()) {
            withStyle(
                SpanStyle(
                    color = palette.accent,
                    background = palette.accentTint,
                    fontWeight = FontWeight.Bold,
                ),
            ) {
                append(seg.difference)
            }
        }
        append(seg.suffix)
    }
    Text(annotated, style = CurveType.japanese(18f), color = palette.ink)
}

@Composable
fun CenteredPageColumn(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Box(
        modifier = modifier.fillMaxWidth(),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = CurveDimens.MaxContentWidth)
                .fillMaxWidth()
                .padding(horizontal = CurveDimens.PagePadding, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            content = content,
        )
    }
}
