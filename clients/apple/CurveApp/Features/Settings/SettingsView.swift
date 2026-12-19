import SwiftUI

struct SettingsView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.openURL) private var openURL

    var body: some View {
        CurvePageContainer {
            VStack(alignment: .leading, spacing: 4) {
                Text("设置")
                    .font(.system(size: 32, weight: .bold))
                    .foregroundStyle(CurveTheme.ink)
                if let username = appState.account?.username {
                    Text("当前账号：\(username) · \(appState.serverEnvironment.label)")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                }
            }

            ProfileFormSection(existingProfile: appState.account?.profile)

            CurvePanel {
                Text("外观主题")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Text("立即生效并保存在当前设备，默认跟随系统设置。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
                HStack(spacing: 8) {
                    ForEach(ThemePreference.allCases) { option in
                        let selected = appState.themePreference == option
                        Button {
                            appState.updateThemePreference(option)
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                                    .font(.system(size: 14))
                                Text(option.label)
                                    .font(.system(size: 14, weight: selected ? .semibold : .regular))
                            }
                            .foregroundStyle(selected ? CurveTheme.accent : CurveTheme.ink)
                            .frame(maxWidth: .infinity, minHeight: 42)
                            .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(selected ? CurveTheme.accentTint : CurveTheme.paper))
                            .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(selected ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            CurvePanel {
                Text("关于 Curve 与产品介绍")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Text("查看 Curve 产品介绍（演示文稿 PDF）及 N5 至 N1 课程来源与许可。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
                if let pdfURL = try? appState.api.resolveURL("/curve-intro.pdf") {
                    Button("查看产品介绍 PDF") {
                        openURL(pdfURL)
                    }
                    .buttonStyle(CurveSecondaryButtonStyle(tinted: true))
                }
                Button("关于与课程来源") {
                    appState.openStudy(.about)
                }
                .buttonStyle(CurveSecondaryButtonStyle())
            }

            CurvePanel {
                Text("服务端环境")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Text("支持在线上正式服与本地测试服之间一键切换，切换后将重新同步会话。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
                ServerEnvironmentCard(showCardWrapper: false)
            }

            CurvePanel {
                Button("退出账号") {
                    Task { await appState.logout() }
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(appState.busy)
            }
        }
    }
}
