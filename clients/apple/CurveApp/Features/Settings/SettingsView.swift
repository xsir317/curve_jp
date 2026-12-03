import SwiftUI

struct SettingsView: View {
    @Environment(AppState.self) private var appState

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
