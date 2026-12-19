package com.curvejp.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.core.ActivityDay
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.CurveDateFormatter
import com.curvejp.app.core.FormalStudyProgress
import com.curvejp.app.core.LearningOverview
import com.curvejp.app.core.LearningStartingLevel
import com.curvejp.app.core.MainTab
import com.curvejp.app.core.ProgressGroup
import com.curvejp.app.core.StarterReplayState
import com.curvejp.app.core.StudyDestination
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.launch
import java.time.LocalDate
import kotlin.math.ceil

@Composable
fun ProgressScreen(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var overview by remember { mutableStateOf<LearningOverview?>(null) }
    var replays by remember { mutableStateOf<List<StarterReplayState.Item>?>(null) }
    var errorMessage by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }

    val showActivity = appState.account?.profile?.showLearningActivity == true

    suspend fun load() {
        loading = true
        errorMessage = ""
        try {
            val res: LearningOverview = appState.api.get("/progress")
            overview = res
            if (res.phases.starter?.eligible == true) {
                replays = runCatching { appState.api.get<StarterReplayState>("/starter-replay").replays }.getOrDefault(emptyList())
            }
        } catch (e: Exception) {
            appState.handlePossibleAuthError(e)
            errorMessage = e.message ?: "加载进度失败。"
        } finally {
            loading = false
        }
    }

    LaunchedEffect(appState.refreshToken) { load() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.paper)
            .verticalScroll(rememberScrollState()),
    ) {
        CenteredPageColumn {
            if (loading && overview == null) {
                CurvePanel {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator()
                        Text("正在加载学习进度…", color = palette.muted)
                    }
                }
            } else if (errorMessage.isNotEmpty()) {
                CurveErrorBanner(errorMessage, "重新加载") { scope.launch { load() } }
            } else if (overview != null) {
                val ov = overview!!
                val formalLevel = ov.formalStudyLevel
                val showBeginnerProgress = formalLevel == null

                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("进度", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                    if (showBeginnerProgress && (ov.n5.nextDue != null || !ov.phases.kana.kanaGraduated)) {
                        val nextLabel = ov.n5.nextDue?.let(CurveDateFormatter::formatReviewTime) ?: "暂无"
                        Text("下次复习 $nextLabel", fontSize = 14.sp, color = palette.muted)
                    }
                }

                if (showBeginnerProgress) {
                    KanaPhaseCard("假名入门", "平假名", "阶段测试", ov.phases.kana)
                }

                if (showBeginnerProgress) {
                    CurvePanel {
                        Text("起步课", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        val starter = ov.phases.starter
                        if (starter?.eligible == true) {
                            CurveMeter("已完成课程", starter.completed, starter.total, " 课")
                        } else {
                            Text(if (starter != null) "完成平假名学习后开放。" else "待开放", fontSize = 14.sp, color = palette.muted)
                        }
                    }
                }

                if (showBeginnerProgress) {
                    ov.phases.katakana?.let {
                        KanaPhaseCard("片假名入门", "片假名", "入门验证", it)
                    }
                }

                if (ov.formalStudy != null || formalLevel != null) {
                    FormalStudyDimensionsCard(ov.formalStudy, formalLevel)
                }

                if (showActivity) {
                    ActivityCalendarCard(ov.activity)
                }

                if (showBeginnerProgress && ov.phases.starter?.eligible == true) {
                    CurvePanel {
                        Text("回放对比", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        when {
                            replays == null -> Text("正在加载回放…", fontSize = 14.sp, color = palette.muted)
                            replays!!.isEmpty() -> Text("在起步课完整听完一段对话后，可以回来重听。", fontSize = 14.sp, color = palette.muted)
                            else -> replays!!.forEach { item ->
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(item.title, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                                    Text("首次听完 ${CurveDateFormatter.formatShortDate(item.playedAt)}", fontSize = 13.sp, color = palette.muted)
                                    CurveAudioControls(appState.audio, item.audio, label = "重听${item.title}")
                                }
                            }
                        }
                    }

                    CurveSecondaryButton("打开起步手册", onClick = {
                        appState.openStudy(StudyDestination.StarterConcepts())
                    })
                }

                val groups = when {
                    formalLevel == "N5" -> ov.n5.groups.filter { it.id != "hiragana" && it.id != "katakana" }
                    showBeginnerProgress -> ov.n5.groups.filter { g ->
                        !(g.id == "hiragana" && ov.phases.kana.kanaGraduated) &&
                            !(g.id == "katakana" && ov.phases.katakana?.kanaGraduated == true)
                    }
                    else -> emptyList()
                }

                Text(if (groups.isEmpty()) "工具与速查" else "按内容查看", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                groups.forEach { group ->
                    ProgressCategoryCard(group) { dim ->
                        appState.openStudy(StudyDestination.StarterReview(focus = dim))
                    }
                }
                CurvePanel(modifier = Modifier.clickable { appState.openStudy(StudyDestination.KanaChartStandalone) }) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("五十音图", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        Text("›", fontSize = 18.sp, color = palette.muted)
                    }
                }

                OutsideInputReminder(onOpenMedia = { appState.selectedTab = MainTab.MEDIA })
            }
        }
    }
}

@Composable
private fun FormalStudyDimensionsCard(progress: FormalStudyProgress?, level: String?) {
    val palette = LocalCurvePalette.current
    val dims = progress?.dimensions.orEmpty()
    CurvePanel {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                if (level != null) "$level 课程能力" else "正式课程能力",
                fontSize = 18.sp,
                fontWeight = FontWeight.SemiBold,
                color = palette.ink,
            )
            if (dims.isNotEmpty()) {
                Text("已掌握 / 已评估", fontSize = 13.sp, color = palette.muted)
            }
        }
        if (dims.isEmpty()) {
            Text("完成正式课程练习后，这里会显示已评估的能力。", fontSize = 14.sp, color = palette.muted)
        } else {
            dims.forEach { item ->
                CurveMeter(item.dimension, item.mastered, item.assessed)
            }
        }
        progress?.comparison?.let { cmp ->
            Text(
                "在两项能力都独立考过的 ${cmp.comparable} 项中，${cmp.weakness}比${cmp.strength}少掌握 ${cmp.fewer} 项。",
                fontSize = 14.sp,
                color = palette.ink,
            )
        }
    }
}

@Composable
private fun KanaPhaseCard(
    title: String,
    script: String,
    exitName: String,
    info: LearningOverview.Phases.KanaPhaseInfo,
) {
    val palette = LocalCurvePalette.current
    CurvePanel {
        Text("$title${if (info.kanaGraduated) "已完成" else ""}", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
        CurveMeter("${script}认读已验证", info.recognitionVerified, info.total)
        CurveMeter("${script}听辨已验证", info.listeningVerified, info.total)
        if (info.levelReady || info.exitPassed) {
            Text("$exitName ${if (info.exitPassed) "已通过" else "可参加"}", fontSize = 14.sp, color = palette.muted)
        }
    }
}

@Composable
private fun ActivityCalendarCard(activity: LearningOverview.Activity) {
    val palette = LocalCurvePalette.current
    var selectedDate by remember(activity.today.date) { mutableStateOf(activity.today.date) }
    val selectedDay = activity.days.find { it.date == selectedDate } ?: activity.today
    val weekLabels = listOf("一", "二", "三", "四", "五", "六", "日")

    val weeks = remember(activity.days) {
        val first = activity.days.firstOrNull()?.date
        val offset = if (first != null) {
            runCatching { LocalDate.parse(first).dayOfWeek.value - 1 }.getOrDefault(0)
        } else 0
        val padded = MutableList<ActivityDay?>(offset) { null } + activity.days
        val mut = padded.toMutableList()
        while (mut.size % 7 != 0) mut.add(null)
        mut.chunked(7)
    }

    val scrollState = rememberScrollState()
    LaunchedEffect(weeks.size) {
        scrollState.scrollTo(scrollState.maxValue)
    }

    CurvePanel {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("学习日历", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            Text("最近 ${activity.days.size} 天", fontSize = 13.sp, color = palette.muted)
        }

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                weekLabels.forEach { l ->
                    Box(modifier = Modifier.size(14.dp, 12.dp), contentAlignment = Alignment.Center) {
                        Text(l, fontSize = 9.sp, color = palette.muted)
                    }
                }
            }
            Row(
                modifier = Modifier.horizontalScroll(scrollState),
                horizontalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                weeks.forEach { week ->
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        week.forEach { day ->
                            if (day != null) {
                                val selected = day.date == selectedDay.date
                                Box(
                                    modifier = Modifier
                                        .size(12.dp)
                                        .clip(RoundedCornerShape(2.5.dp))
                                        .background(palette.heatColor(day.intensity))
                                        .border(
                                            width = if (selected) 1.5.dp else 0.dp,
                                            color = if (selected) palette.ink else Color.Transparent,
                                            shape = RoundedCornerShape(2.5.dp),
                                        )
                                        .clickable { selectedDate = day.date },
                                )
                            } else {
                                Spacer(Modifier.size(12.dp))
                            }
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("作答少 ", fontSize = 11.sp, color = palette.muted)
            for (lvl in 0..4) {
                Box(
                    modifier = Modifier
                        .padding(horizontal = 1.5.dp)
                        .size(11.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(palette.heatColor(lvl)),
                )
            }
            Text(" 多", fontSize = 11.sp, color = palette.muted)
        }

        HorizontalDivider(color = palette.line)
        Text(CurveDateFormatter.formatCalendarDay(selectedDay.date), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            CurveMetricTile("初练知识点", "${selectedDay.newItems} 个", Modifier.weight(1f))
            CurveMetricTile("已作答", "${selectedDay.answers} 题", Modifier.weight(1f))
            CurveMetricTile("其中复习", "${selectedDay.reviews} 题", Modifier.weight(1f))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProgressCategoryCard(group: ProgressGroup, onPracticeDimension: (String) -> Unit) {
    val palette = LocalCurvePalette.current
    val fullyUnavailable = group.total > 0 && group.unavailable == group.total
    val initialStatus = remember(group.id) {
        listOf("learning", "unlearned", "mastered", "unavailable").firstOrNull { group.countFor(it) > 0 } ?: "unlearned"
    }
    var expanded by remember { mutableStateOf(false) }
    var selectedStatus by remember(group.id) { mutableStateOf(initialStatus) }
    var page by remember(group.id, selectedStatus) { mutableIntStateOf(0) }

    val statusLabels = listOf(
        "mastered" to "已掌握",
        "learning" to "已学待掌握",
        "unlearned" to "未学习",
        "unavailable" to "待开放评估",
    )
    val pageSize = 24
    val filtered = remember(group.items, selectedStatus) { group.items.filter { it.state == selectedStatus } }
    val pageCount = maxOf(1, ceil(filtered.size / pageSize.toDouble()).toInt())
    val clampedPage = page.coerceIn(0, pageCount - 1)

    CurvePanel {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { expanded = !expanded }
                .padding(vertical = 2.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                (if (expanded) "▾ " else "▸ ") + group.label,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                color = palette.ink,
            )
            Text(
                if (fullyUnavailable) "待开放评估" else "${group.mastered} / ${group.total} 已掌握",
                fontSize = 14.sp,
                color = palette.muted,
            )
        }

        if (expanded) {
            if (!fullyUnavailable) {
                group.dimensions.forEach { d ->
                    CurveMeter(d.label, d.mastered, d.total)
                }
            }
            group.wordPractice?.let { wp ->
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("在可同时验证的词里，${wp.dimension}比${wp.comparedWith}少掌握 ${wp.fewer} 个义项。", fontSize = 14.sp, color = palette.ink)
                    CurveMinimalButton("练习${wp.dimension}", onClick = { onPracticeDimension(wp.dimension) })
                }
            }
            if (fullyUnavailable) {
                Text("下列条目来自课程参考清单，独立掌握评估待开放。", fontSize = 13.sp, color = palette.muted)
            } else {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    statusLabels.filter { it.first != "unavailable" || group.unavailable > 0 }.forEach { (code, label) ->
                        val active = selectedStatus == code
                        Surface(
                            shape = CircleShape,
                            color = if (active) palette.accentTint else palette.paper,
                            border = BorderStroke(1.dp, if (active) palette.accent else palette.line),
                            modifier = Modifier.clickable {
                                selectedStatus = code
                                page = 0
                            },
                        ) {
                            Text(
                                "$label ${group.countFor(code)}",
                                fontSize = 13.sp,
                                color = if (active) palette.accent else palette.ink,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            )
                        }
                    }
                }
            }

            if (filtered.isEmpty()) {
                Text("暂无条目。", fontSize = 14.sp, color = palette.muted)
            } else {
                val slice = filtered.subList(clampedPage * pageSize, minOf(filtered.size, (clampedPage + 1) * pageSize))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    slice.forEach { item ->
                        Column(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(palette.paper)
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                        ) {
                            Text(item.label, style = CurveType.japanese(15f, FontWeight.Medium), color = palette.ink)
                            if (!item.detail.isNullOrEmpty()) {
                                Text(item.detail, fontSize = 11.sp, color = palette.muted)
                            }
                        }
                    }
                }
                if (pageCount > 1) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CurveMinimalButton("上一页", enabled = clampedPage > 0, onClick = { page = clampedPage - 1 })
                        Text("${clampedPage + 1} / $pageCount 页", fontSize = 13.sp, color = palette.muted)
                        CurveMinimalButton("下一页", enabled = clampedPage + 1 < pageCount, onClick = { page = clampedPage + 1 })
                    }
                }
            }
        }
    }
}
