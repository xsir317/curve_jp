# Curve Android App (Kotlin / Jetpack Compose)

原生 Kotlin + Jetpack Compose (Material 3) Android 客户端，支持 **Android 8.0+ (API 26+)**，对接 Curve `/api/v1` 接口并忠实还原网页端视觉与交互规范。

## 功能覆盖

- **视觉、外观与设置**：遵循 Curve 浅/深色配色表（暖白 `#FAF8F4` / 炭黑 `#16171A`、藍主色 `#2F4B7C` / `#8FB0E8`），所有日文容器均标注 `LocaleList("ja")`。外观默认跟随系统，支持在「设置 → 外观主题」手动切换浅色 / 深色并持久化；设置支持学习起点单列选择、补学课程多选（`supplementalLevels`）、10/15/20/30 分钟快捷档位与自定义输入，保存后给出状态反馈。
- **完整学习流程**：登录 / 邀请码注册、今日页（每日时间入口、正式课 `formalToday` 复习/新学摘要、紧凑补学课程目录、假名日预算与 `extra-review` 加练）、平假名 & 片假名（含分组 `reviewPreview` 复习回顾、同音假名键入提示、拨音分界提示与说明）、起步课（含句型替换对照原句/句型提示、`reveal` 查看参考答案、错答保留与清空、统一内容报错及输入预览）、起步课分组复习（`grouped: true`、`preview` 回顾卡与 `continue-preview`、`consonantHint` 占位提示、作答后保留题面与本人作答）、N5–N1 课程与跨级「今日复习」（五级内容层级、贴底练习操作区、`reviewPreview` / `startsPractice`、`consonantHint`、`targetExpression` 温和引导、生命周期联动的前台单调计时 `timing: "foreground"` / `foregroundMs`、卡片外折叠「掌握设置」二次确认与内容报错、暂停长课提示、429 `Retry-After` 等待）、按 `formalStudyLevel` 分级的进度页（「工具与速查」降级）、常规期阅读、固定听读（统一正常/慢速/暂停音频控件）、日语影视推荐（紧凑难度条与默认折叠的题材筛选、同步至最新作品清单）、关于与产品介绍 PDF（`/curve-intro.pdf`）。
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
