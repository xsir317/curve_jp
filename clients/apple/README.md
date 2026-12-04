# Curve Apple App (macOS / iOS / iPadOS)

原生 SwiftUI 多平台客户端，支持 **macOS 14+**、**iOS 17+**、**iPadOS 17+**，对接 Curve `/api/v1` 接口并忠实还原网页端的设计基调与浅/深色配色体系。

## 功能覆盖

- **自适应多端布局**：iPhone 使用底部标签栏，iPadOS / macOS 使用 `NavigationSplitView` 侧边栏与居中书页排版，进入学习后自动收起主导航。
- **完整学习流程**：登录 / 邀请码注册、学习安排引导（含学习起点选择：`零基础 / N5 / N4`）与设置、今日页（含假名日预算、`extra-review` 加练与起点排序）、平假名 & 片假名完整学习流（新字含同音假名键入提示、促音、重点读音、认读、听辨、辨音、拼读、原位作答反馈、阶段测试）、起步课（先听自动上报回放、看对话行内查词与掌握声明、单词读音、听写、替换、小结、内容问题举报）、起步课复习、起步手册、N5 日课、N4 正式课程与 N3 纯文本预览课程、常规期阅读与产出批改/追问、固定听读。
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
