import SwiftUI

struct KatakanaHomeView: View {
    @Environment(AppState.self) private var appState
    let onExit: () -> Void

    @State private var study: KanaStudyState?
    @State private var errorMessage: String = ""
    @State private var loading: Bool = false
    @State private var starting: Bool = false

    private var minutes: Int { appState.account?.profile?.minutes ?? 10 }

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(exitTitle: "返回今日", title: "片假名", onExit: onExit)

            CurvePageContainer {
                if loading && study == nil {
                    CurvePanel {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("正在加载片假名单元…").foregroundStyle(CurveTheme.muted)
                        }
                    }
                } else if !errorMessage.isEmpty {
                    CurveErrorBanner(message: errorMessage, reloadLabel: "重新加载") {
                        Task { await load() }
                    }
                } else if let study {
                    let available = (study.enabled ?? true) && (study.eligible ?? study.katakanaEligible)
                    let graduated = available && study.progress.kanaGraduated

                    VStack(alignment: .leading, spacing: 4) {
                        Text("片假名")
                            .font(.system(size: 28, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)
                        if available && !graduated {
                            Text("认读已验证 \(study.progress.recognitionVerified) / \(study.progress.total)，听辨已验证 \(study.progress.listeningVerified) / \(study.progress.total)")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }
                    }

                    if available && !graduated {
                        KanaPlanCard(
                            study: study,
                            minutes: minutes,
                            katakana: true,
                            busy: starting,
                            onOpenSettings: {
                                onExit()
                                appState.selectedTab = .settings
                            },
                            onStart: { mode in
                                Task { await start(mode: mode) }
                            }
                        )
                    } else {
                        CurvePanel {
                            Text(graduated ? "片假名入门验证已通过。" : (study.enabled == false ? "片假名单元暂未开放。" : "完成起步期课程后可开始学习。"))
                                .font(.system(size: 15))
                                .foregroundStyle(CurveTheme.ink)
                            Button(graduated ? "查看五十音图" : "返回今日") {
                                onExit()
                                if graduated { appState.selectedTab = .kana }
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        }
                    }
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .task {
            await load()
        }
    }

    private func load() async {
        loading = true
        errorMessage = ""
        defer { loading = false }
        do {
            study = try await appState.api.get("/katakana")
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }

    private func start(mode: KanaStartMode) async {
        starting = true
        errorMessage = ""
        defer { starting = false }
        do {
            var body: [String: Any] = ["action": "start"]
            if mode != .daily { body["mode"] = mode.rawValue }
            let result: KanaStudyResult = try await appState.api.post("/katakana", body: body)
            study = result.state
            if result.state.lesson?.question != nil && !result.state.progress.kanaGraduated {
                appState.openStudy(.katakanaLesson(result.state))
            }
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }
}
