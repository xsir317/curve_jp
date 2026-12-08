# Curve Apple App (macOS / iOS / iPadOS)

原生 SwiftUI 多平台客户端，支持 **macOS 14+**、**iOS 17+**、**iPadOS 17+**，对接 Curve `/api/v1` 接口并忠实还原网页端的设计基调与浅/深色配色体系。

## 功能覆盖

- **自适应多端布局**：iPhone 使用底部标签栏（今日 / 进度 / 影视推荐 / 设置），iPadOS / macOS 使用 `NavigationSplitView` 侧边栏与居中书页排版，进入学习后自动收起主导航。
- **完整学习流程**：登录 / 邀请码注册、学习安排引导（学习起点 `零基础 / N5 / N4 / N3 / N2 / N1` 首次确认与设置调整、N2/N1 选修词汇开关）、今日页（按起点排序、补学课程、假名日预算与 `extra-review` 加练）、平假名 & 片假名全流程（含同音假名键入提示、原位作答反馈与阶段测试）、起步课（含句型替换错答保留与清空、统一内容报错及输入预览）、起步课复习与手册、N5 日课（含「已完全掌握」声明）、N4/N3/N2/N1 课程（含汉字卡、四片段 `letter-order` 排序、错答保留原作答、429 `Retry-After` 倒计时等待）、跨级「今日复习」（`/api/v1/formal-review` 含延期/低优先说明与再练一组）、正式课程能力进度、常规期阅读与固定听读、日语影视推荐、关于与产品介绍 PDF（`/curve-intro.pdf`）。
- **五十音图与 A4 导出**：免登录速查、单音播放高亮、同音假名（`じ/ぢ`、`ず/づ`、`を`）读音与键入提示，支持生成 A4 横向 PDF / 原生打印。
- **罗马字实时预览 & 受保护音频**：内置罗马字转假名实时预览引擎，共享持久化 Cookie Jar 播放公开及受保护音频，支持 `1.0×` 与 `0.75×` 慢速及多段队列连续播放。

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
