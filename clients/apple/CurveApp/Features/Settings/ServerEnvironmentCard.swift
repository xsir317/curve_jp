import SwiftUI

/// Reusable server environment switcher (Production / Local / Custom) with live health check.
struct ServerEnvironmentCard: View {
    @Environment(AppState.self) private var appState
    var showCardWrapper: Bool = true

    @State private var selectedEnv: ServerEnvironment = .local
    @State private var customURLInput: String = ""
    @State private var healthStatus: String = ""
    @State private var healthOK: Bool? = nil
    @State private var checkingHealth: Bool = false

    var body: some View {
        Group {
            if showCardWrapper {
                CurvePanel { content }
            } else {
                VStack(alignment: .leading, spacing: 12) { content }
            }
        }
        .onAppear {
            selectedEnv = appState.serverEnvironment
            customURLInput = appState.serverURL
        }
        .onChange(of: appState.serverURL) { _, newURL in
            selectedEnv = ServerEnvironment.detect(for: newURL)
            customURLInput = newURL
        }
    }

    @ViewBuilder
    private var content: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("环境切换")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)

            HStack(spacing: 8) {
                ForEach(ServerEnvironment.allCases) { env in
                    let active = selectedEnv == env
                    Button {
                        selectedEnv = env
                        healthStatus = ""
                        healthOK = nil
                        if let preset = env.presetURL {
                            customURLInput = preset
                            Task {
                                await appState.selectServerEnvironment(env)
                                healthStatus = "已切换至\(env.label)：\(appState.serverURL)"
                                healthOK = nil
                            }
                        }
                    } label: {
                        Text(env.label)
                            .font(.system(size: 14, weight: active ? .semibold : .regular))
                            .foregroundStyle(active ? CurveTheme.accent : CurveTheme.ink)
                            .frame(maxWidth: .infinity)
                            .frame(minHeight: 40)
                            .background(
                                RoundedRectangle(cornerRadius: CurveTheme.controlRadius)
                                    .fill(active ? CurveTheme.accentTint : CurveTheme.paper)
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: CurveTheme.controlRadius)
                                    .stroke(active ? CurveTheme.accent : CurveTheme.line, lineWidth: active ? 1.5 : 1)
                            )
                    }
                    .buttonStyle(.plain)
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                Text("线上正式：\(ServerEnvironment.productionURL)")
                Text("本地测试：\(ServerEnvironment.localURL)")
            }
            .font(.system(size: 12))
            .foregroundStyle(CurveTheme.muted)

            TextField(ServerEnvironment.productionURL, text: $customURLInput)
                #if os(iOS)
                .textInputAutocapitalization(.never)
                .keyboardType(.URL)
                #endif
                .autocorrectionDisabled(true)
                .textFieldStyle(.plain)
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(CurveTheme.paper))
                .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(CurveTheme.line, lineWidth: 1))
                .onChange(of: customURLInput) { _, newValue in
                    selectedEnv = ServerEnvironment.detect(for: newValue)
                }

            HStack(spacing: 10) {
                Button("应用地址") {
                    Task {
                        await appState.updateServerURL(customURLInput)
                        healthStatus = "已切换至 \(appState.serverURL)"
                        healthOK = nil
                    }
                }
                .buttonStyle(CurveSecondaryButtonStyle())

                Button(checkingHealth ? "检测中…" : "测试连通") {
                    Task { await checkHealth() }
                }
                .buttonStyle(CurveSecondaryButtonStyle(tinted: true))
                .disabled(checkingHealth)
            }

            if !healthStatus.isEmpty {
                Text(healthStatus)
                    .font(.system(size: 13))
                    .foregroundStyle(
                        healthOK == true ? CurveTheme.correct :
                            healthOK == false ? CurveTheme.incorrect : CurveTheme.muted
                    )
            }
        }
    }

    private func checkHealth() async {
        checkingHealth = true
        defer { checkingHealth = false }
        let normalized = CurveAPIClient.normalizeBaseURL(customURLInput)
        let probe = CurveAPIClient(baseURLString: normalized)
        do {
            let ok = try await probe.checkHealth()
            healthOK = ok
            healthStatus = ok ? "连接正常（\(normalized)/api/health ok）" : "服务响应异常"
        } catch {
            healthOK = false
            healthStatus = error.localizedDescription
        }
    }
}
