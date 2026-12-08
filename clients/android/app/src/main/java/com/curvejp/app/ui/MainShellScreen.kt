package com.curvejp.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Book
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.AuthPhase
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.MainTab
import com.curvejp.app.core.StudyDestination
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.launch

@Composable
fun CurveRootScreen(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        appState.bootstrap()
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.paper)
            .statusBarsPadding(),
    ) {
        if (appState.showPublicKanaChart) {
            KanaChartScreen(
                appState = appState,
                showBackButton = true,
                onBack = { appState.showPublicKanaChart = false },
            )
        } else {
            when (appState.authPhase) {
                AuthPhase.LOADING -> {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
                    ) {
                        Text("Curve", style = CurveType.brand, color = palette.accent)
                        val err = appState.bootstrapError
                        if (err != null) {
                            Text(err, fontSize = 15.sp, color = palette.incorrect, textAlign = TextAlign.Center)
                            CurveSecondaryButton("重新连接", onClick = { scope.launch { appState.bootstrap() } })
                            CurveMinimalButton("前往登录或更改服务地址", onClick = { appState.authPhase = AuthPhase.UNAUTHENTICATED })
                        } else {
                            CircularProgressIndicator(color = palette.accent)
                            Text("正在打开学习页…", fontSize = 15.sp, color = palette.muted)
                        }
                    }
                }
                AuthPhase.UNAUTHENTICATED -> AccessScreen(appState)
                AuthPhase.NEEDS_PROFILE -> ProfileSetupScreen(appState)
                AuthPhase.READY -> MainShellScreen(appState)
            }
        }
    }
}

@Composable
private fun MainShellScreen(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val activeStudy = appState.activeStudy

    if (activeStudy != null) {
        when (activeStudy) {
            is StudyDestination.HiraganaLesson -> KanaStudyScreen(appState, activeStudy.initial, katakana = false) { appState.exitStudy() }
            is StudyDestination.KatakanaHome -> KatakanaHomeScreen(appState) { appState.exitStudy() }
            is StudyDestination.KatakanaLesson -> KanaStudyScreen(appState, activeStudy.initial, katakana = true) { appState.openStudy(StudyDestination.KatakanaHome) }
            is StudyDestination.StarterLesson -> StarterLessonScreen(appState) { appState.exitStudy() }
            is StudyDestination.StarterReview -> StarterReviewScreen(appState, activeStudy.focus) { appState.exitStudy() }
            is StudyDestination.StarterConcepts -> StarterConceptsScreen(appState) { appState.exitStudy() }
            is StudyDestination.N5Study -> N5StudyScreen(appState, activeStudy.readingEnabled) { appState.exitStudy() }
            is StudyDestination.CourseStudy -> CourseStudyScreen(appState, activeStudy.level) { appState.exitStudy() }
            is StudyDestination.RegularReading -> RegularReadingScreen(appState) { appState.exitStudy() }
            is StudyDestination.FixedListening -> FixedListeningScreen(appState) { appState.exitStudy() }
            is StudyDestination.KanaChartStandalone -> KanaChartScreen(appState, showBackButton = true) { appState.exitStudy() }
            is StudyDestination.About -> AboutScreen(appState) { appState.exitStudy() }
        }
        return
    }

    Scaffold(
        containerColor = palette.paper,
        topBar = {
            Column(modifier = Modifier.fillMaxWidth().background(palette.paper)) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Curve", style = CurveType.brand, color = palette.accent)
                    IconButton(onClick = { appState.selectedTab = MainTab.SETTINGS }) {
                        Icon(
                            imageVector = Icons.Default.Settings,
                            contentDescription = "设置",
                            tint = if (appState.selectedTab == MainTab.SETTINGS) palette.accent else palette.ink,
                        )
                    }
                }
                HorizontalDivider(color = palette.line)
            }
        },
        bottomBar = {
            Column {
                HorizontalDivider(color = palette.line)
                NavigationBar(containerColor = palette.paper, tonalElevation = 0.dp) {
                    val navItems = listOf(
                        Triple(MainTab.TODAY, "今日", Icons.Default.Book),
                        Triple(MainTab.PROGRESS, "进度", Icons.Default.BarChart),
                        Triple(MainTab.MEDIA, "影视推荐", Icons.Default.Movie),
                        Triple(MainTab.SETTINGS, "设置", Icons.Default.Settings),
                    )
                    navItems.forEach { (tab, label, icon) ->
                        val selected = appState.selectedTab == tab
                        NavigationBarItem(
                            selected = selected,
                            onClick = { appState.selectedTab = tab },
                            icon = { Icon(icon, contentDescription = label) },
                            label = { Text(label, fontSize = 12.sp) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = palette.accent,
                                selectedTextColor = palette.accent,
                                indicatorColor = palette.accentTint,
                                unselectedIconColor = palette.muted,
                                unselectedTextColor = palette.muted,
                            ),
                        )
                    }
                }
            }
        },
    ) { innerPadding ->
        Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
            when (appState.selectedTab) {
                MainTab.TODAY -> TodayScreen(appState)
                MainTab.PROGRESS -> ProgressScreen(appState)
                MainTab.MEDIA -> MediaCatalogScreen(appState)
                MainTab.SETTINGS -> SettingsScreen(appState)
            }
        }
    }
}
