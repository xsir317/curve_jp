# Curve Apple App (macOS / iOS / iPadOS)

原生 SwiftUI 多平台客户端，支持 **macOS 14+**、**iOS 17+**、**iPadOS 17+**，对接 Curve `/api/v1` 接口并忠实还原网页端的设计基调与浅/深色配色体系。

## 功能覆盖

- **外观与设置**：默认跟随系统，支持在「设置 → 外观主题」手动切换浅色 / 深色并持久化；支持学习起点单列选择、补学课程多选（`supplementalLevels`）、10/15/20/30 分钟快捷档位与自定义输入，保存后给出状态反馈。
- **自适应多端布局**：iPhone 使用底部标签栏（今日 / 进度 / 影视推荐 / 设置），iPadOS / macOS 使用 `NavigationSplitView` 侧边栏与居中书页排版，进入学习后自动收起主导航。macOS 端支持桌面键盘流（键入题自动聚焦、`Enter` 推进、`1`–`4` 选答、`R` 重播与键位提示），iOS/iPadOS 保持触控优先并隐藏桌面键位提示。
- **完整学习流程**：登录 / 邀请码注册、今日页（每日时间入口、正式课 `formalToday` 复习/新学摘要、紧凑补学课程目录、假名日预算与 `extra-review` 加练）、平假名 & 片假名（含分组 `reviewPreview` 复习回顾、同音假名键入提示、拨音分界提示与说明）、起步课（含句型替换对照原句/句型提示、`reveal` 查看参考答案、错答保留与清空、统一内容报错及输入预览）、起步课分组复习（`grouped: true`、`preview` 回顾卡与 `continue-preview`、`consonantHint` 占位提示、作答后保留题面与本人作答）、N5–N1 课程与跨级「今日复习」（五级内容层级、`reviewPreview` / `startsPractice`、`consonantHint`、`targetExpression` 温和引导、前台单调计时 `timing: "foreground"` / `foregroundMs`、卡片外折叠「掌握设置」二次确认与内容报错、暂停长课提示、429 `Retry-After` 等待）、按 `formalStudyLevel` 分级的进度页（「工具与速查」降级）、常规期阅读与固定听读、日语影视推荐（紧凑难度条与默认折叠的题材筛选、同步至最新作品清单）、关于与产品介绍 PDF（`/curve-intro.pdf`）。
- **五十音图与 A4 导出**：免登录速查、单音播放高亮、同音假名（`じ/ぢ`、`ず/づ`、`を`）读音与键入提示，支持生成 A4 横向 PDF / 原生打印。
- **罗马字实时预览 & 统一音频控件**：内置罗马字转假名实时预览与拨音 `n'` 分界提示引擎（兼容全角/弯单引号），共享持久化 Cookie Jar 播放公开及受保护音频，统一提供正常 `1.0×` / 慢速 `0.75×` 播放与暂停切换及多段队列连续播放。

## 环境配置与运行测试

- **线上正式**：`https://curve.ku10.com`（Debug 和 Release 构建默认）
- **本地测试**：`http://127.0.0.1:3000`
- **自定义**：可在登录页底部或「设置 → 服务端环境」随时一键切换线上/本地/自定义地址并执行健康检查。

1. 本地联调时确保 Curve 后端运行在 `http://127.0.0.1:3000`（预置本地测试账号 `demo` / `curve123456`）。
2. 双击打开 `Curve.xcodeproj` 选择 macOS / iPhone / iPad 目标直接运行，或用命令行构建测试：

```bash
xcodegen generate
xcodebuild -project Curve.xcodeproj -scheme Curve -destination 'platform=macOS' test CODE_SIGNING_ALLOWED=NO
xcodebuild -project Curve.xcodeproj -scheme Curve -destination 'generic/platform=iOS Simulator' build CODE_SIGNING_ALLOWED=NO
```
