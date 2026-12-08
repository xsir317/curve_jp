# Curve Android App (Kotlin / Jetpack Compose)

原生 Kotlin + Jetpack Compose (Material 3) Android 客户端，支持 **Android 8.0+ (API 26+)**，对接 Curve `/api/v1` 接口并忠实还原网页端视觉与交互规范。

## 功能覆盖

- **视觉与排版**：遵循 Curve 浅/深色配色表（暖白 `#FAF8F4` / 炭黑 `#16171A`、藍主色 `#2F4B7C` / `#8FB0E8`），所有日文容器均标注 `LocaleList("ja")` 保证日文字形准确。
- **完整学习流程**：登录 / 邀请码注册、首次学习安排（学习起点 `零基础 / N5 / N4 / N3 / N2 / N1` 首次确认与设置调整、N2/N1 选修词汇开关）、今日页（按起点排序、补学课程、假名日预算与 `extra-review` 加练）、平假名 & 片假名全流程（含同音假名键入提示、原位作答反馈与字符级差异高亮、辨音答对自动前进、罗马字实时预览）、起步课全流程（含句型替换错答保留与清空、统一内容报错及输入预览）、起步课复习与手册、N5 日课（含「已完全掌握」声明）、N4/N3/N2/N1 课程（含汉字卡、四片段 `letter-order` 排序、错答保留原作答、429 `Retry-After` 倒计时等待）、跨级「今日复习」（`/api/v1/formal-review`）、正式课程能力进度、常规期阅读、固定听读、日语影视推荐、关于与产品介绍 PDF（`/curve-intro.pdf`）。
- **五十音图与 A4 打印**：免登录速查、点击播放高亮、同音假名读音与键入提示、原生 Android `PrintManager` A4 横向 PDF 打印。
- **多环境配置（BuildConfig + 应用内切换）**：
  - **线上正式**：`https://curve.ku10.com`（Debug 和 Release 构建默认）
  - **本地测试**：`http://10.0.2.2:3000`（Android 模拟器直连宿主机 `localhost:3000`）
  - 支持在登录页底部和「设置 → 服务端环境」一键切换线上/本地/自定义地址并执行健康检查。

## 构建与测试

```bash
./gradlew assembleDebug testDebugUnitTest
```

生成的 APK 位于 `app/build/outputs/apk/debug/app-debug.apk`。
