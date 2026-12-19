# Curve 原生客户端（Apple / Android）

面向 Curve `/api/v1` 接口开发的原生多平台客户端，遵循 [客户端接入指南](../docs/api/client-guide.md)、[OpenAPI 规范](../docs/api/openapi.yaml) 与 [外观约定](../docs/api/client-appearance.md)。

**Android 与 Apple 已完成 2026-12-11 Web UI 交互、分组教学与复习、正式课前台计时及拨音分界提示同步。** 详细验收项见 [本轮同步与验收](../docs/api/native-client-review.md#2026-12-11-原生-ui-同步)。

## 目录结构

- [`apple/`](apple/README.md) — SwiftUI 多平台 App（macOS 14+ / iOS 17+ / iPadOS 17+），使用 XcodeGen（`project.yml`）管理工程。
- [`android/`](android/README.md) — Kotlin + Jetpack Compose（Material 3）Android App（Android 8.0+ / API 26+）。

## 服务端环境配置

两个客户端均默认指向线上正式域名 `https://curve.ku10.com`，并内置「线上正式 / 本地测试 / 自定义」一键切换（位于登录页底部与「设置 → 服务端环境」）：

- **线上正式**：`https://curve.ku10.com`
- **本地测试**：Apple 端默认 `http://127.0.0.1:3000`，Android 模拟器默认 `http://10.0.2.2:3000`
- **自定义**：支持任意局域网 IP 或自建 HTTPS 域名，并内置 `/api/health` 连通性检查。

已保存旧域名的客户端可在服务端环境里重新选择「线上正式」，切换后用原账号登录。

## 签名与构建说明

- **Apple 真机运行**：在 Xcode 打开 `clients/apple/Curve.xcodeproj`，在 `Signing & Capabilities` 中选择你自己的 Apple Developer Team 即可真机编译安装。
- **Android 构建**：在 `clients/android/` 目录运行 `./gradlew assembleDebug testDebugUnitTest`。
