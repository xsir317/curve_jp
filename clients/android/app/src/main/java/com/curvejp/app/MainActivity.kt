package com.curvejp.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.remember
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.ThemePreference
import com.curvejp.app.theme.CurveTheme
import com.curvejp.app.ui.CurveRootScreen

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val appState = remember { CurveAppState(applicationContext) }
            val systemDark = isSystemInDarkTheme()
            val darkTheme = when (appState.themePreference) {
                ThemePreference.SYSTEM -> systemDark
                ThemePreference.LIGHT -> false
                ThemePreference.DARK -> true
            }
            CurveTheme(darkTheme = darkTheme) {
                CurveRootScreen(appState)
            }
        }
    }
}
