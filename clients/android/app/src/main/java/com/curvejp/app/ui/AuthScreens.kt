package com.curvejp.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import com.curvejp.app.core.CurveAPIClient
import com.curvejp.app.core.CurveAppState
import com.curvejp.app.core.LearningGoal
import com.curvejp.app.core.LearningStartingLevel
import com.curvejp.app.core.Profile
import com.curvejp.app.core.ProfileSavePayload
import com.curvejp.app.core.ServerEnvironment
import com.curvejp.app.core.StudyDestination
import com.curvejp.app.core.ThemePreference
import com.curvejp.app.theme.CurveDimens
import com.curvejp.app.theme.CurveType
import com.curvejp.app.theme.LocalCurvePalette
import kotlinx.coroutines.launch

@Composable
fun AccessScreen(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var isRegister by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var inviteCode by remember { mutableStateOf("") }
    var errorMessage by remember { mutableStateOf("") }

    var showServerConfig by remember { mutableStateOf(false) }

    fun submit() {
        errorMessage = ""
        scope.launch {
            try {
                if (isRegister) {
                    appState.register(username, password, inviteCode)
                } else {
                    appState.login(username, password)
                }
            } catch (e: Exception) {
                errorMessage = e.message ?: "操作失败，请稍后重试。"
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.paper)
            .verticalScroll(rememberScrollState()),
    ) {
        CenteredPageColumn {
            Spacer(Modifier.height(12.dp))
            Text("Curve", style = CurveType.brand, color = palette.accent)
            Text("开始学日语", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = palette.ink)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("登录后继续学日语，或使用邀请码注册。", fontSize = 15.sp, color = palette.muted)
            }
            Text(
                "查看五十音图",
                fontSize = 15.sp,
                color = palette.accent,
                textDecoration = TextDecoration.Underline,
                modifier = Modifier.clickable { appState.showPublicKanaChart = true },
            )

            CurvePanel {
                Row(modifier = Modifier.fillMaxWidth()) {
                    AuthModeTab("登录", selected = !isRegister, modifier = Modifier.weight(1f)) {
                        isRegister = false
                        errorMessage = ""
                    }
                    AuthModeTab("邀请码注册", selected = isRegister, modifier = Modifier.weight(1f)) {
                        isRegister = true
                        errorMessage = ""
                    }
                }
                HorizontalDivider(color = palette.line)

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("用户名", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                    CurveTextField(
                        value = username,
                        onValueChange = { username = it },
                        placeholder = "输入用户名（如 demo）",
                        enabled = !appState.busy,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                    )
                    if (isRegister) {
                        Text("2 至 32 个字母、汉字、数字、短横线或下划线。", fontSize = 12.sp, color = palette.muted)
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("密码", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        enabled = !appState.busy,
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        placeholder = { Text("输入密码", color = palette.muted) },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = if (isRegister) ImeAction.Next else ImeAction.Done,
                        ),
                        keyboardActions = KeyboardActions(onDone = { if (!isRegister) submit() }),
                        shape = androidx.compose.foundation.shape.RoundedCornerShape(CurveDimens.ControlRadius),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedContainerColor = palette.paper,
                            unfocusedContainerColor = palette.paper,
                            focusedBorderColor = palette.accent,
                            unfocusedBorderColor = palette.line,
                            focusedTextColor = palette.ink,
                            unfocusedTextColor = palette.ink,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (isRegister) {
                        Text("8 至 128 个字符。", fontSize = 12.sp, color = palette.muted)
                    }
                }

                if (isRegister) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("邀请码", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                        CurveTextField(
                            value = inviteCode,
                            onValueChange = { inviteCode = it },
                            placeholder = "输入一次性邀请码",
                            enabled = !appState.busy,
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = { submit() }),
                        )
                    }
                }

                CurvePrimaryButton(
                    text = if (appState.busy) "请稍等…" else if (isRegister) "创建账号" else "登录",
                    onClick = { submit() },
                    enabled = !appState.busy && username.isNotBlank() && password.isNotEmpty() && (!isRegister || inviteCode.isNotBlank()),
                )

                if (errorMessage.isNotEmpty()) {
                    Text(errorMessage, fontSize = 14.sp, color = palette.incorrect)
                }
            }

            // Server environment switcher (Production / Local / Custom)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = (if (showServerConfig) "▾ " else "▸ ") + "当前环境：${appState.serverEnvironment.label}（${appState.serverURL}）",
                    fontSize = 13.sp,
                    color = palette.muted,
                    modifier = Modifier.clickable { showServerConfig = !showServerConfig },
                )
                if (showServerConfig) {
                    CurvePanel {
                        ServerEnvironmentSection(appState = appState)
                    }
                }
            }
        }
    }
}

@Composable
private fun AuthModeTab(title: String, selected: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val palette = LocalCurvePalette.current
    Column(
        modifier = modifier
            .clickable(onClick = onClick)
            .padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = title,
            fontSize = 15.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            color = if (selected) palette.accent else palette.muted,
        )
        Spacer(Modifier.height(8.dp))
        HorizontalDivider(
            thickness = 2.dp,
            color = if (selected) palette.accent else androidx.compose.ui.graphics.Color.Transparent,
        )
    }
}

@Composable
fun ProfileSetupScreen(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.paper)
            .verticalScroll(rememberScrollState()),
    ) {
        CenteredPageColumn {
            Text("Curve", style = CurveType.brand, color = palette.accent)
            Text("学习安排", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = palette.ink)
            Text("选择学习起点和每天可以投入的时间。", fontSize = 15.sp, color = palette.muted)
            ProfileFormCard(appState = appState, existing = null)
            CurveMinimalButton(
                text = "退出账号",
                enabled = !appState.busy,
                onClick = { scope.launch { appState.logout() } },
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ProfileFormCard(appState: CurveAppState, existing: Profile?) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()

    var selectedGoals by remember(existing) {
        mutableStateOf(existing?.goals?.toSet() ?: setOf("hobby"))
    }
    var minutesText by remember(existing) {
        mutableStateOf((existing?.minutes ?: 10).toString())
    }
    var domainsText by remember(existing) {
        mutableStateOf(existing?.domains?.joinToString("、") ?: "")
    }
    var includeElectives by remember(existing) {
        mutableStateOf(existing?.includeAdvancedElectives == true)
    }
    var showActivity by remember(existing) {
        mutableStateOf(existing?.showLearningActivity ?: false)
    }
    val existingStartingLevel = existing?.effectiveStartingLevel
    var startingLevel by remember(existing) {
        mutableStateOf(existingStartingLevel)
    }
    var selectedSupplements by remember(existing) {
        mutableStateOf(
            existing?.supplementalLevels.orEmpty().mapNotNull { LearningStartingLevel.fromId(it) }.toSet(),
        )
    }
    var errorMessage by remember { mutableStateOf("") }
    var savedNotice by remember { mutableStateOf(false) }

    val minutePresets = listOf(10, 15, 20, 30)
    val supplementCandidates = listOf(
        LearningStartingLevel.N5,
        LearningStartingLevel.N4,
        LearningStartingLevel.N3,
        LearningStartingLevel.N2,
    )
    val supplementChoices = supplementCandidates.filter {
        LearningStartingLevel.isSupplementalLevel(startingLevel ?: existingStartingLevel, it)
    }

    CurvePanel {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("学习起点", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            Text("调整起点会影响后续的新学安排。已开始的课程会保留进度。", fontSize = 13.sp, color = palette.muted)
            LearningStartingLevel.entries.forEach { level ->
                val selected = startingLevel == level
                Surface(
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(CurveDimens.ControlRadius),
                    color = if (selected) palette.accentTint else palette.paper,
                    border = BorderStroke(if (selected) 1.5.dp else 1.dp, if (selected) palette.accent else palette.line),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(enabled = !appState.busy) {
                            startingLevel = level
                            errorMessage = ""
                            savedNotice = false
                        },
                ) {
                    Text(
                        (if (selected) "✓ " else "") + level.label,
                        fontSize = 15.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (selected) palette.accent else palette.ink,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                    )
                }
            }
        }

        if (existing != null && supplementChoices.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("补学课程", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    supplementChoices.forEach { level ->
                        val checked = level in selectedSupplements
                        Surface(
                            shape = androidx.compose.foundation.shape.RoundedCornerShape(CurveDimens.ControlRadius),
                            color = if (checked) palette.accentTint else palette.paper,
                            border = BorderStroke(1.dp, if (checked) palette.accent else palette.line),
                            modifier = Modifier.clickable(enabled = !appState.busy) {
                                selectedSupplements = if (checked) selectedSupplements - level else selectedSupplements + level
                                savedNotice = false
                            },
                        ) {
                            Text(
                                (if (checked) "✓ " else "") + level.id,
                                fontSize = 14.sp,
                                fontWeight = if (checked) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (checked) palette.accent else palette.ink,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                            )
                        }
                    }
                }
                Text("关闭某一级后，将暂停该级新学、续做和复习。重新开启可接着学。", fontSize = 13.sp, color = palette.muted)
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("学习目的", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            Text("可多选", fontSize = 13.sp, color = palette.muted)
        }

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            LearningGoal.entries.forEach { goal ->
                val checked = goal.id in selectedGoals
                Surface(
                    shape = CircleShape,
                    color = if (checked) palette.accentTint else palette.paper,
                    border = BorderStroke(1.dp, if (checked) palette.accent else palette.line),
                    modifier = Modifier.clickable(enabled = !appState.busy) {
                        selectedGoals = if (checked) selectedGoals - goal.id else selectedGoals + goal.id
                        savedNotice = false
                    },
                ) {
                    Text(
                        text = (if (checked) "✓ " else "") + goal.label,
                        fontSize = 14.sp,
                        color = if (checked) palette.accent else palette.ink,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                    )
                }
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("每天学习时间（分钟）", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                minutePresets.forEach { preset ->
                    val selected = minutesText.trim() == preset.toString()
                    Surface(
                        shape = androidx.compose.foundation.shape.RoundedCornerShape(8.dp),
                        color = if (selected) palette.accentTint else palette.paper,
                        border = BorderStroke(1.dp, if (selected) palette.accent else palette.line),
                        modifier = Modifier
                            .weight(1f)
                            .clickable(enabled = !appState.busy) {
                                minutesText = preset.toString()
                                savedNotice = false
                            },
                    ) {
                        Text(
                            "$preset 分钟",
                            fontSize = 13.sp,
                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (selected) palette.accent else palette.ink,
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                            modifier = Modifier.padding(vertical = 9.dp),
                        )
                    }
                }
            }
            CurveTextField(
                value = minutesText,
                onValueChange = {
                    minutesText = it.filter(Char::isDigit)
                    savedNotice = false
                },
                placeholder = "10",
                enabled = !appState.busy,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("感兴趣的话题", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
            CurveTextField(
                value = domainsText,
                onValueChange = { domainsText = it },
                placeholder = "如料理、旅行",
                enabled = !appState.busy,
            )
            Text("可选，多个话题用逗号或顿号隔开。", fontSize = 13.sp, color = palette.muted)
        }

        if (existing != null) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("学习 N2、N1 选修词汇", fontSize = 15.sp, fontWeight = FontWeight.Medium, color = palette.ink)
                    Text("核心课完成后可开始选修。关闭会暂停选修新课和后续复习，已学进度保留。", fontSize = 12.sp, color = palette.muted)
                }
                Switch(
                    checked = includeElectives,
                    onCheckedChange = { includeElectives = it },
                    enabled = !appState.busy,
                    colors = SwitchDefaults.colors(checkedTrackColor = palette.accent),
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("显示学习日历和今日记录", fontSize = 15.sp, fontWeight = FontWeight.Medium, color = palette.ink)
                    Text("在今日和进度页展示每日作答量与 365 天日历", fontSize = 12.sp, color = palette.muted)
                }
                Switch(
                    checked = showActivity,
                    onCheckedChange = { showActivity = it },
                    enabled = !appState.busy,
                    colors = SwitchDefaults.colors(checkedTrackColor = palette.accent),
                )
            }
        }

        CurvePrimaryButton(
            text = if (appState.busy) "正在保存…" else if (existing != null) "保存" else "进入今日",
            enabled = !appState.busy,
            onClick = {
                errorMessage = ""
                savedNotice = false
                // Only require startingLevel on initial setup; legacy accounts without startingLevel may save other fields.
                if (existing == null && startingLevel == null) {
                    errorMessage = "请选择学习起点。"
                    return@CurvePrimaryButton
                }
                if (selectedGoals.isEmpty()) {
                    errorMessage = "请至少选择一项学习目的。"
                    return@CurvePrimaryButton
                }
                val mins = minutesText.trim().toIntOrNull()
                if (mins == null || mins !in 1..1440) {
                    errorMessage = "每天学习时间需为 1 到 1440 之间的整数。"
                    return@CurvePrimaryButton
                }
                val domains = domainsText.split(',', '，', '、')
                    .map { it.trim() }
                    .filter { it.isNotEmpty() }
                    .distinct()
                    .take(12)
                val orderedGoals = LearningGoal.entries.map { it.id }.filter { it in selectedGoals }
                val picked = startingLevel
                val startingToSend = if (picked != null && picked != existingStartingLevel && existingStartingLevel == null) picked else null
                val changeToSend = if (picked != null && picked != existingStartingLevel && existingStartingLevel != null) picked else null
                val activeSupplements = if (existing != null && supplementChoices.isNotEmpty()) {
                    supplementChoices.filter { it in selectedSupplements }
                } else null
                scope.launch {
                    try {
                        appState.saveProfile(
                            ProfileSavePayload(
                                goals = orderedGoals,
                                minutes = mins,
                                domains = domains,
                                showLearningActivity = if (existing != null) showActivity else false,
                                includeAdvancedElectives = if (existing != null) includeElectives else null,
                                supplementalLevels = activeSupplements,
                                startingLevel = startingToSend,
                                changeStartingLevel = changeToSend,
                            ),
                        )
                        savedNotice = true
                    } catch (e: Exception) {
                        appState.handlePossibleAuthError(e)
                        errorMessage = e.message ?: "保存失败，请重试。"
                    }
                }
            },
        )

        if (savedNotice) {
            Text("设置已保存。", fontSize = 14.sp, color = palette.correct)
        }
        if (errorMessage.isNotEmpty()) {
            Text(errorMessage, fontSize = 14.sp, color = palette.incorrect)
        }
    }
}

@Composable
fun ServerEnvironmentSection(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val scope = rememberCoroutineScope()
    var selectedEnv by remember(appState.serverURL) { mutableStateOf(appState.serverEnvironment) }
    var serverInput by remember(appState.serverURL) { mutableStateOf(appState.serverURL) }
    var healthMsg by remember { mutableStateOf("") }
    var healthOk by remember { mutableStateOf<Boolean?>(null) }
    var checking by remember { mutableStateOf(false) }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("环境切换", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ServerEnvironment.entries.forEach { env ->
                val active = selectedEnv == env
                Surface(
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(CurveDimens.ControlRadius),
                    color = if (active) palette.accentTint else palette.paper,
                    border = BorderStroke(if (active) 1.5.dp else 1.dp, if (active) palette.accent else palette.line),
                    modifier = Modifier
                        .weight(1f)
                        .clickable {
                            selectedEnv = env
                            healthMsg = ""
                            healthOk = null
                            val preset = env.presetUrl
                            if (preset != null) {
                                serverInput = preset
                                scope.launch {
                                    appState.selectServerEnvironment(env)
                                    healthMsg = "已切换至${env.label}：${appState.serverURL}"
                                }
                            }
                        },
                ) {
                    Text(
                        text = env.label,
                        fontSize = 14.sp,
                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (active) palette.accent else palette.ink,
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        modifier = Modifier.padding(vertical = 10.dp),
                    )
                }
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("线上正式：${ServerEnvironment.productionUrl}", fontSize = 12.sp, color = palette.muted)
            Text("本地测试：${ServerEnvironment.localUrl}", fontSize = 12.sp, color = palette.muted)
        }
        CurveTextField(
            value = serverInput,
            onValueChange = {
                serverInput = it
                selectedEnv = ServerEnvironment.detect(it)
            },
            placeholder = ServerEnvironment.productionUrl,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            CurveSecondaryButton(
                text = "应用地址",
                onClick = {
                    scope.launch {
                        appState.updateServerURL(serverInput)
                        healthOk = null
                        healthMsg = "已切换至 ${appState.serverURL}"
                    }
                },
                modifier = Modifier.weight(1f),
            )
            CurveSecondaryButton(
                text = if (checking) "检测中…" else "测试连通",
                tinted = true,
                enabled = !checking,
                onClick = {
                    scope.launch {
                        checking = true
                        val normalized = CurveAPIClient.normalizeBaseURL(serverInput)
                        val probe = CurveAPIClient(initialBaseURL = normalized)
                        try {
                            val ok = probe.checkHealth()
                            healthOk = ok
                            healthMsg = if (ok) "连接正常（$normalized/api/health ok）" else "服务响应异常"
                        } catch (e: Exception) {
                            healthOk = false
                            healthMsg = e.message ?: "连接失败"
                        }
                        checking = false
                    }
                },
                modifier = Modifier.weight(1f),
            )
        }
        if (healthMsg.isNotEmpty()) {
            Text(
                healthMsg,
                fontSize = 13.sp,
                color = when (healthOk) {
                    true -> palette.correct
                    false -> palette.incorrect
                    null -> palette.muted
                },
            )
        }
    }
}

@Composable
fun SettingsScreen(appState: CurveAppState) {
    val palette = LocalCurvePalette.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.paper)
            .verticalScroll(rememberScrollState()),
    ) {
        CenteredPageColumn {
            Text("设置", fontSize = 30.sp, fontWeight = FontWeight.Bold, color = palette.ink)
            appState.account?.username?.let {
                Text("当前账号：$it · ${appState.serverEnvironment.label}", fontSize = 14.sp, color = palette.muted)
            }

            ProfileFormCard(appState = appState, existing = appState.account?.profile)

            CurvePanel {
                Text("外观主题", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                Text("立即生效并保存在当前设备，默认跟随系统设置。", fontSize = 13.sp, color = palette.muted)
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ThemePreference.entries.forEach { option ->
                        val selected = appState.themePreference == option
                        Surface(
                            shape = androidx.compose.foundation.shape.RoundedCornerShape(CurveDimens.ControlRadius),
                            color = if (selected) palette.accentTint else palette.paper,
                            border = BorderStroke(if (selected) 1.5.dp else 1.dp, if (selected) palette.accent else palette.line),
                            modifier = Modifier
                                .weight(1f)
                                .clickable { appState.updateThemePreference(option) },
                        ) {
                            Text(
                                (if (selected) "✓ " else "") + option.label,
                                fontSize = 14.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (selected) palette.accent else palette.ink,
                                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                                modifier = Modifier.padding(vertical = 10.dp),
                            )
                        }
                    }
                }
            }

            CurvePanel {
                Text("关于 Curve 与产品介绍", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                Text("查看 Curve 产品介绍（演示文稿 PDF）及 N5 至 N1 课程来源与许可。", fontSize = 13.sp, color = palette.muted)
                CurveSecondaryButton("查看产品介绍 PDF", tinted = true, onClick = {
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(appState.api.resolveURL("/curve-intro.pdf"))))
                    }
                })
                CurveSecondaryButton("关于与课程来源", onClick = {
                    appState.openStudy(StudyDestination.About)
                })
            }

            CurvePanel {
                Text("服务端环境", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = palette.ink)
                Text("支持在线上正式服与本地测试服之间一键切换，切换后将重新同步会话。", fontSize = 13.sp, color = palette.muted)
                ServerEnvironmentSection(appState = appState)
            }

            CurvePanel {
                CurveSecondaryButton(
                    text = "退出账号",
                    enabled = !appState.busy,
                    onClick = { scope.launch { appState.logout() } },
                )
            }
        }
    }
}
