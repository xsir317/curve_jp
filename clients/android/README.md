# Curve Android App (Kotlin / Jetpack Compose)

原生 Kotlin + Jetpack Compose (Material 3) Android 客户端，支持 **Android 8.0+ (API 26+)**，对接 Curve `/api/v1` 接口并忠实还原网页端视觉与交互规范。

## 功能覆盖

- **视觉与排版**：遵循 Curve 浅/深色配色表（暖白 `#FAF8F4` / 炭黑 `#16171A`、藍主色 `#2F4B7C` / `#8FB0E8`），所有日文容器均标注 `LocaleList("ja")` 保证日文字形准确。
- **完整学习流程**：登录 / 邀请码注册、首次学习安排与设置、今日页、平假名 & 片假名全流程（含字符级差异高亮、1秒答对自动前进、罗马字实时预览）、起步课全流程（含先听回放上报、查词与掌握声明、内容报错）、起步课复习、起步手册、N5 日课、常规期阅读（3 秒轮询、理解题、产出批改、问一下追问）、固定听读、进度总览（365 天热力图日历、回放对比、分类分页）。
- **五十音图与 A4 打印**：免登录速查、点击播放高亮、原生 Android `PrintManager` A4 横向 PDF 打印。
- **多环境配置（BuildConfig + 应用内切换）**：
  - **线上正式**：`https://curve.pbpacer.com`（Release 构建默认）
  - **本地测试**：`http://10.0.2.2:3000`（Debug 构建默认，Android 模拟器直连宿主机 `localhost:3000`）
  - 支持在登录页底部和「设置 → 服务端环境」一键切换线上/本地/自定义地址并执行健康检查。

## 构建与测试

```bash
./gradlew assembleDebug testDebugUnitTest
```

生成的 APK 位于 `app/build/outputs/apk/debug/app-debug.apk`。
