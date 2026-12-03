import SwiftUI

struct AccessView: View {
    @Environment(AppState.self) private var appState

    enum Mode: String { case login, register }

    @State private var mode: Mode = .login
    @State private var username: String = ""
    @State private var password: String = ""
    @State private var inviteCode: String = ""
    @State private var errorMessage: String = ""

    @State private var showServerConfig: Bool = false

    private var registering: Bool { mode == .register }

    var body: some View {
        CurvePageContainer(maxWidth: 480) {
            Spacer(minLength: 12)

            VStack(alignment: .leading, spacing: 8) {
                Text("Curve")
                    .font(CurveTheme.brandFont)
                    .foregroundStyle(CurveTheme.accent)
                Text("从平假名开始")
                    .font(.system(size: 32, weight: .bold))
                    .foregroundStyle(CurveTheme.ink)
                HStack(spacing: 4) {
                    Text("登录后继续学日语，或使用邀请码注册。")
                        .foregroundStyle(CurveTheme.muted)
                    Button("查看五十音图") {
                        appState.showPublicKanaChart = true
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(CurveTheme.accent)
                    .underline()
                }
                .font(.system(size: 15))
            }
            .padding(.bottom, 8)

            CurvePanel {
                HStack(spacing: 0) {
                    modeTab(title: "登录", target: .login)
                    modeTab(title: "邀请码注册", target: .register)
                }
                .overlay(alignment: .bottom) {
                    Divider().overlay(CurveTheme.line)
                }

                VStack(alignment: .leading, spacing: 14) {
                    fieldGroup(title: "用户名", note: registering ? "2 至 32 个字母、汉字、数字、短横线或下划线。" : nil) {
                        TextField("输入用户名（如 demo）", text: $username)
                            #if os(iOS)
                            .textInputAutocapitalization(.never)
                            #endif
                            .autocorrectionDisabled(true)
                            .textFieldStyle(.plain)
                            .padding(.horizontal, 12)
                            .frame(minHeight: 46)
                            .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(CurveTheme.paper))
                            .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(CurveTheme.line, lineWidth: 1))
                    }

                    fieldGroup(title: "密码", note: registering ? "8 至 128 个字符。" : nil) {
                        SecureField("输入密码", text: $password)
                            .textFieldStyle(.plain)
                            .padding(.horizontal, 12)
                            .frame(minHeight: 46)
                            .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(CurveTheme.paper))
                            .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(CurveTheme.line, lineWidth: 1))
                            .onSubmit {
                                if !registering { submit() }
                            }
                    }

                    if registering {
                        fieldGroup(title: "邀请码", note: nil) {
                            TextField("输入一次性邀请码", text: $inviteCode)
                                #if os(iOS)
                                .textInputAutocapitalization(.never)
                                #endif
                                .autocorrectionDisabled(true)
                                .textFieldStyle(.plain)
                                .padding(.horizontal, 12)
                                .frame(minHeight: 46)
                                .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(CurveTheme.paper))
                                .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(CurveTheme.line, lineWidth: 1))
                                .onSubmit { submit() }
                        }
                    }

                    Button(appState.busy ? "请稍等…" : registering ? "创建账号" : "登录") {
                        submit()
                    }
                    .buttonStyle(CurvePrimaryButtonStyle())
                    .disabled(appState.busy || username.trimmingCharacters(in: .whitespaces).isEmpty || password.isEmpty || (registering && inviteCode.trimmingCharacters(in: .whitespaces).isEmpty))

                    if !errorMessage.isEmpty {
                        Text(errorMessage)
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.incorrect)
                    }
                }
            }

            // Server environment switcher (Production / Local / Custom)
            DisclosureGroup(isExpanded: $showServerConfig) {
                ServerEnvironmentCard(showCardWrapper: true)
                    .padding(.top, 8)
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "server.rack")
                    Text("当前环境：\(appState.serverEnvironment.label)（\(appState.serverURL)）")
                        .lineLimit(1)
                }
                .font(.system(size: 13))
                .foregroundStyle(CurveTheme.muted)
            }
            .tint(CurveTheme.accent)
            .padding(.top, 4)
        }
    }

    private func modeTab(title: String, target: Mode) -> some View {
        let active = mode == target
        return Button {
            mode = target
            errorMessage = ""
        } label: {
            VStack(spacing: 10) {
                Text(title)
                    .font(.system(size: 15, weight: active ? .semibold : .regular))
                    .foregroundStyle(active ? CurveTheme.accent : CurveTheme.muted)
                Rectangle()
                    .fill(active ? CurveTheme.accent : Color.clear)
                    .frame(height: 2)
            }
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(appState.busy)
    }

    private func fieldGroup<Field: View>(title: String, note: String?, @ViewBuilder field: () -> Field) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            field()
            if let note {
                Text(note)
                    .font(.system(size: 12))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
    }

    private func submit() {
        errorMessage = ""
        Task {
            do {
                if registering {
                    try await appState.register(username: username, password: password, inviteCode: inviteCode)
                } else {
                    try await appState.login(username: username, password: password)
                }
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}
