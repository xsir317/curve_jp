package com.curvejp.app.ui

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
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.VolumeUp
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.AnswerDiffSegment
import com.curvejp.app.core.AudioPlayerManager
import com.curvejp.app.core.RomajiConverter
import com.curvejp.app.theme.CurveDimens
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette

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

    LaunchedEffect(key, autoPlay) {
        if (autoPlay && urls.isNotEmpty()) {
            audio.playSequence(urls = urls, rate = 1.0f, key = key, onComplete = onComplete)
        }
    }

    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(
                onClick = { audio.playSequence(urls = urls, rate = 1.0f, key = key, onComplete = onComplete) },
                shape = RoundedCornerShape(CurveDimens.ControlRadius),
                border = null,
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = palette.accentTint,
                    contentColor = palette.accent,
                ),
                modifier = Modifier.heightIn(min = 46.dp),
            ) {
                if (isThisActive && audio.isLoading) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = palette.accent)
                } else {
                    Icon(
                        imageVector = if (isThisActive && audio.isPlaying) Icons.Default.VolumeUp else Icons.Default.PlayArrow,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                }
                Spacer(Modifier.width(6.dp))
                Text(if (autoPlay) "再听一次" else label, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }

            OutlinedButton(
                onClick = { audio.playSequence(urls = urls, rate = 0.75f, key = key, onComplete = onComplete) },
                shape = RoundedCornerShape(CurveDimens.ControlRadius),
                border = BorderStroke(1.dp, palette.line),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = palette.surface,
                    contentColor = palette.ink,
                ),
                modifier = Modifier.heightIn(min = 46.dp),
            ) {
                Text("慢速 0.75×", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        val err = audio.errorMessage
        if (err != null && (isThisActive || audio.activeKey == null)) {
            Text(err, fontSize = 13.sp, color = palette.muted)
        }
    }
}

data class CurveInlineAnswerResult(
    val correct: Boolean,
    val submitted: String? = null,
    val continueLabel: String = "下一题",
    val onContinue: () -> Unit,
)

@Composable
fun CurveAnswerForm(
    instruction: String,
    busy: Boolean,
    script: RomajiConverter.Script = RomajiConverter.Script.HIRAGANA,
    showInputGuide: Boolean = true,
    resetKey: String = "",
    inlineResult: CurveInlineAnswerResult? = null,
    inlineDetail: (@Composable () -> Unit)? = null,
    onAnswer: (String?) -> Unit,
) {
    val palette = LocalCurvePalette.current
    var input by remember(resetKey) { mutableStateOf("") }
    var guideExpanded by remember(resetKey) { mutableStateOf(false) }

    val isLocked = busy || inlineResult != null
    val displayedInput = inlineResult?.submitted ?: input
    val preview = remember(displayedInput, script) {
        val converted = RomajiConverter.preview(displayedInput, script)
        if (converted == displayedInput) "" else converted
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

        if (showInputGuide && inlineResult == null) {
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

        OutlinedTextField(
            value = displayedInput,
            onValueChange = { if (!isLocked) input = it },
            enabled = !isLocked,
            singleLine = true,
            placeholder = {
                Text("输入假名或罗马字", color = palette.muted, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
            },
            textStyle = CurveType.japanese(20f, lineHeightMultiplier = 1.3f).copy(
                color = palette.ink,
                textAlign = TextAlign.Center,
            ),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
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
            modifier = Modifier.fillMaxWidth(),
        )

        Text(
            text = preview.ifEmpty { " " },
            style = CurveType.japanese(16f, FontWeight.Medium),
            color = palette.accent,
        )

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
