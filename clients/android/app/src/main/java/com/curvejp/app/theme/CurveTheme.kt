package com.curvejp.app.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

data class CurvePalette(
    val paper: Color,
    val surface: Color,
    val ink: Color,
    val muted: Color,
    val line: Color,
    val accent: Color,
    val accentText: Color,
    val accentTint: Color,
    val correct: Color,
    val incorrect: Color,
) {
    fun heatColor(intensity: Int): Color = when (intensity) {
        1 -> accent.copy(alpha = 0.24f)
        2 -> accent.copy(alpha = 0.48f)
        3 -> accent.copy(alpha = 0.74f)
        4 -> accent
        else -> line.copy(alpha = 0.65f)
    }
}

val LightCurvePalette = CurvePalette(
    paper = Color(0xFFFAF8F4),
    surface = Color(0xFFFFFFFF),
    ink = Color(0xFF1F2328),
    muted = Color(0xFF6B7280),
    line = Color(0xFFE5E2DA),
    accent = Color(0xFF2F4B7C),
    accentText = Color(0xFFFFFFFF),
    accentTint = Color(0xFFEDF1F7),
    correct = Color(0xFF2E7D5B),
    incorrect = Color(0xFFB4472E),
)

val DarkCurvePalette = CurvePalette(
    paper = Color(0xFF16171A),
    surface = Color(0xFF1F2125),
    ink = Color(0xFFE6E4DF),
    muted = Color(0xFF9AA0A6),
    line = Color(0xFF2E3136),
    accent = Color(0xFF8FB0E8),
    accentText = Color(0xFF16171A),
    accentTint = Color(0xFF252E3F),
    correct = Color(0xFF6CC79B),
    incorrect = Color(0xFFE8917A),
)

val LocalCurvePalette = staticCompositionLocalOf { LightCurvePalette }

object CurveDimens {
    val PagePadding = 20.dp
    val CardRadius = 16.dp
    val ControlRadius = 10.dp
    val MinTapTarget = 48.dp
    val MaxContentWidth = 640.dp
}

object CurveType {
    val japaneseLocale = LocaleList("ja")

    val brand = TextStyle(
        fontFamily = FontFamily.Serif,
        fontWeight = FontWeight.Medium,
        fontSize = 24.sp,
        letterSpacing = (-0.8).sp,
    )

    fun japanese(sizeSp: Float, weight: FontWeight = FontWeight.Normal, lineHeightMultiplier: Float = 1.6f): TextStyle =
        TextStyle(
            fontFamily = FontFamily.SansSerif,
            fontWeight = weight,
            fontSize = sizeSp.sp,
            lineHeight = (sizeSp * lineHeightMultiplier).sp,
            localeList = japaneseLocale,
        )

    fun textbookKana(sizeSp: Float): TextStyle =
        TextStyle(
            fontFamily = FontFamily.Serif,
            fontWeight = FontWeight.Normal,
            fontSize = sizeSp.sp,
            lineHeight = (sizeSp * 1.15f).sp,
            localeList = japaneseLocale,
        )
}

@Composable
fun CurveTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val palette = if (darkTheme) DarkCurvePalette else LightCurvePalette
    val colorScheme = if (darkTheme) {
        darkColorScheme(
            primary = palette.accent,
            onPrimary = palette.accentText,
            background = palette.paper,
            onBackground = palette.ink,
            surface = palette.surface,
            onSurface = palette.ink,
            outline = palette.line,
            error = palette.incorrect,
        )
    } else {
        lightColorScheme(
            primary = palette.accent,
            onPrimary = palette.accentText,
            background = palette.paper,
            onBackground = palette.ink,
            surface = palette.surface,
            onSurface = palette.ink,
            outline = palette.line,
            error = palette.incorrect,
        )
    }

    CompositionLocalProvider(LocalCurvePalette provides palette) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = Typography(),
            content = content,
        )
    }
}
