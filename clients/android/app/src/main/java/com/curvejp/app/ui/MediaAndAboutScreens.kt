package com.curvejp.app.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.curvejp.app.R
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.MediaRecommendation
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.serialization.builtins.ListSerializer

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MediaCatalogScreen(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val context = LocalContext.current

    val works = remember {
        runCatching {
            val raw = context.resources.openRawResource(R.raw.media_recommendations).bufferedReader().use { it.readText() }
            appState.api.json.decodeFromString(ListSerializer(MediaRecommendation.serializer()), raw)
        }.getOrDefault(emptyList())
    }

    var selectedCategory by remember { mutableStateOf("all") }
    var selectedTags by remember { mutableStateOf(emptySet<String>()) }
    var selectedDifficulty by remember { mutableStateOf("all") }
    var showFilters by remember { mutableStateOf(false) }

    val categories = listOf("all" to "全部", "drama" to "日剧", "film" to "电影", "anime" to "动漫", "other" to "其他")
    val allTags = listOf("日常", "体育", "职场", "美食", "奇幻", "科幻", "青春", "悬疑", "科普", "历史", "音乐", "医疗", "律政", "爱情")
    val difficulties = listOf("all" to "不限", "easy" to "较易", "medium" to "中等", "hard" to "较难")

    val filtered = remember(works, selectedCategory, selectedTags, selectedDifficulty) {
        works.filter { it.matches(selectedCategory, selectedTags, selectedDifficulty) }
    }
    val hasFilters = selectedCategory != "all" || selectedTags.isNotEmpty() || selectedDifficulty != "all"

    fun openExternal(url: String) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.paper)
            .verticalScroll(rememberScrollState()),
    ) {
        CenteredPageColumn {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("日语影视推荐", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                Text("按类型、题材和日语听力难度挑选日剧、电影、动漫和其他日语视频。", fontSize = 14.sp, color = palette.muted)
            }

            CurvePanel {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    categories.forEach { (id, label) ->
                        val active = selectedCategory == id
                        Surface(
                            shape = CircleShape,
                            color = if (active) palette.accentTint else palette.paper,
                            border = BorderStroke(1.dp, if (active) palette.accent else palette.line),
                            modifier = Modifier.clickable { selectedCategory = id },
                        ) {
                            Text(
                                label,
                                fontSize = 14.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (active) palette.accent else palette.ink,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("听力难度", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = palette.muted)
                    Row(
                        modifier = Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        difficulties.forEach { (id, label) ->
                            val active = selectedDifficulty == id
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = if (active) palette.accentTint else palette.paper,
                                border = BorderStroke(1.dp, if (active) palette.accent else palette.line),
                                modifier = Modifier.clickable { selectedDifficulty = id },
                            ) {
                                Text(
                                    label,
                                    fontSize = 13.sp,
                                    fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                                    color = if (active) palette.accent else palette.ink,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                )
                            }
                        }
                    }
                    if (hasFilters) {
                        Text(
                            "清除筛选",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = palette.accent,
                            textDecoration = TextDecoration.Underline,
                            modifier = Modifier.clickable {
                                selectedCategory = "all"
                                selectedTags = emptySet()
                                selectedDifficulty = "all"
                            },
                        )
                    }
                }

                Text(
                    (if (showFilters) "▾ " else "▸ ") +
                        if (selectedTags.isNotEmpty()) "题材筛选（已选 ${selectedTags.size} 项）" else "题材筛选",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Medium,
                    color = palette.accent,
                    modifier = Modifier.clickable { showFilters = !showFilters },
                )

                if (showFilters) {
                    Text("可多选，作品需符合全部所选题材。", fontSize = 12.sp, color = palette.muted)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        allTags.forEach { tag ->
                            val active = tag in selectedTags
                            Surface(
                                shape = CircleShape,
                                color = if (active) palette.accentTint else palette.paper,
                                border = BorderStroke(1.dp, if (active) palette.accent else palette.line),
                                modifier = Modifier.clickable {
                                    selectedTags = if (active) selectedTags - tag else selectedTags + tag
                                },
                            ) {
                                Text(
                                    tag,
                                    fontSize = 13.sp,
                                    color = if (active) palette.accent else palette.ink,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                )
                            }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("作品清单", fontSize = 19.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                Text("${filtered.size} 部作品", fontSize = 14.sp, color = palette.muted)
            }

            if (filtered.isEmpty()) {
                CurvePanel {
                    Text(if (works.isEmpty()) "作品清单整理中。" else "没有符合这些条件的作品。", fontSize = 15.sp, color = palette.muted)
                }
            } else {
                filtered.forEach { work ->
                    CurvePanel {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Surface(shape = CircleShape, color = palette.accentTint) {
                                    Text(work.categoryLabel, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = palette.accent, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
                                }
                                work.listeningDifficultyLabel?.let { diff ->
                                    Surface(shape = CircleShape, color = palette.paper) {
                                        Text("听力$diff", fontSize = 12.sp, color = palette.muted, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
                                    }
                                }
                            }
                            work.douban?.let { db ->
                                Text(
                                    "豆瓣 ${"%.1f".format(db.score)}",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = palette.accent,
                                    textDecoration = TextDecoration.Underline,
                                    modifier = Modifier.clickable { openExternal(db.url) },
                                )
                            }
                        }

                        Text(work.titleZh, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                        if (work.titleJa != work.titleZh) {
                            Text(work.titleJa, style = CurveType.japanese(15f), color = palette.muted)
                        }
                        if (work.tags.isNotEmpty()) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                work.tags.forEach { tag ->
                                    Surface(shape = RoundedCornerShape(6.dp), color = palette.paper) {
                                        Text(tag, fontSize = 12.sp, color = palette.muted, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
                                    }
                                }
                            }
                        }
                        if (work.viewingStatus == "unwatched") {
                            Text("未完整观看 · 参考公开评价", fontSize = 12.sp, color = palette.muted)
                        }
                        Text(work.description, fontSize = 15.sp, color = palette.ink, lineHeight = 22.sp)

                        work.watchLinks?.takeIf { it.isNotEmpty() }?.let { links ->
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("正版观看", fontSize = 13.sp, color = palette.muted)
                                links.forEach { link ->
                                    Text(
                                        link.label,
                                        fontSize = 13.sp,
                                        color = palette.accent,
                                        textDecoration = TextDecoration.Underline,
                                        modifier = Modifier.clickable { openExternal(link.url) },
                                    )
                                }
                            }
                        }
                        work.sources?.takeIf { it.isNotEmpty() }?.let { links ->
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("参考来源", fontSize = 13.sp, color = palette.muted)
                                links.forEach { link ->
                                    Text(
                                        link.label,
                                        fontSize = 13.sp,
                                        color = palette.accent,
                                        textDecoration = TextDecoration.Underline,
                                        modifier = Modifier.clickable { openExternal(link.url) },
                                    )
                                }
                            }
                        }
                    }
                }
            }

            CurveMinimalButton("在浏览器中查看网页版影视推荐", onClick = {
                openExternal(appState.api.resolveURL("/media"))
            })
        }
    }
}

@Composable
fun AboutScreen(appState: CurveAppState, onExit: () -> Unit) {
    val palette = LocalCurvePalette.current
    val context = LocalContext.current

    fun openExternal(url: String) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }

    Column(modifier = Modifier.fillMaxSize().background(palette.paper)) {
        StudyTopBar("返回", "关于 Curve", onExit = onExit)
        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            CenteredPageColumn {
                Text("Curve", style = CurveType.brand, color = palette.accent)
                Text("关于 Curve", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = palette.ink)
                Text("面向中文母语者的日语学习应用，覆盖从零基础到 N1 的系统课程与跨级复习。", fontSize = 15.sp, color = palette.muted)

                CurvePanel {
                    Text("产品介绍（演示文稿 PDF）", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                    Text("查看 Curve 设计理念、N5 至 N1 课程体系与核心功能介绍。", fontSize = 14.sp, color = palette.muted)
                    CurvePrimaryButton("打开 Curve 产品介绍 PDF", onClick = {
                        openExternal(appState.api.resolveURL("/curve-intro.pdf"))
                    })
                }

                CurvePanel {
                    Text("课程来源与许可", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                    Text(
                        "N5 到 N1 的词形、读音、句型和分级参考 OpenJLPT 0.3.0。感谢 OpenJLPT 贡献者，以及提供词汇和汉字分级参考的 Jonathan Waller。",
                        fontSize = 14.sp,
                        color = palette.ink,
                        lineHeight = 21.sp,
                    )
                    Text(
                        "OpenJLPT 用 James William Breen 和 EDRDG 的 JMdict、KANJIDIC2 核对词形和读音，并使用 Tatoeba 提供的上游词汇例句。N5 部分词中读音的切分参考 Doublevil 与贡献者的 JmdictFurigana。",
                        fontSize = 14.sp,
                        color = palette.ink,
                        lineHeight = 21.sp,
                    )
                    Text(
                        "Curve 核对读音、拆分用法，并按教学目标调整课次和优先级。课内中文讲解、例句、短文和练习由 Curve 编写。派生索引沿用 CC BY-SA 4.0。",
                        fontSize = 14.sp,
                        color = palette.ink,
                        lineHeight = 21.sp,
                    )
                    Text(
                        "课程安排参考社区分级和官方样题。各级能力要求与题型可查阅国际交流基金的 JLPT 说明。",
                        fontSize = 14.sp,
                        color = palette.ink,
                        lineHeight = 21.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        CurveMinimalButton("查看网页版说明", onClick = { openExternal(appState.api.resolveURL("/about")) })
                        CurveMinimalButton("JLPT 官方说明", onClick = { openExternal("https://www.jpf.go.jp/j/project/japanese/test/") })
                    }
                }
            }
        }
    }
}
