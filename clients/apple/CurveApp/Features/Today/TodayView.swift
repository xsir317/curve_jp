import SwiftUI

struct TodayView: View {
    @Environment(AppState.self) private var appState

    @State private var study: KanaStudyState?
    @State private var todayActivity: ActivityDay?
    @State private var errorMessage: String = ""
    @State private var loading: Bool = false
    @State private var starting: Bool = false

    private var minutes: Int { appState.account?.profile?.minutes ?? 10 }
    private var showActivity: Bool { appState.account?.profile?.showLearningActivity == true }

    var body: some View {
        CurvePageContainer {
            if loading && study == nil {
                CurvePanel {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text("正在加载今日安排…")
                            .foregroundStyle(CurveTheme.muted)
                    }
                }
            } else if let study {
                let progress = study.progress
                let showStarter = study.starterEnabled && progress.exitPassed
                let showRegular = (study.regularMaterialEnabled == true) && study.katakanaEligible
                let showN5 = study.n5StudyEnabled == true

                VStack(alignment: .leading, spacing: 4) {
                    Text("今日")
                        .font(.system(size: 32, weight: .bold))
                        .foregroundStyle(CurveTheme.ink)
                    Text(phaseSummary(for: progress))
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                }
                .padding(.bottom, 4)

                if showN5 {
                    CurvePanel {
                        Text("N5 日课")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        Button("继续新学与复习") {
                            appState.openStudy(.n5Study(readingEnabled: showRegular))
                        }
                        .buttonStyle(CurvePrimaryButtonStyle())
                    }
                }

                if showRegular {
                    CurvePanel {
                        Text("常规期阅读")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        if showN5 {
                            Button("进入阅读课") {
                                appState.openStudy(.regularReading)
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        } else {
                            Button("进入阅读课") {
                                appState.openStudy(.regularReading)
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                        }
                    }
                }

                if study.katakanaEligible {
                    CurvePanel {
                        Text("片假名")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        Text("对照认识的平假名学习字形，再拼读外来词。")
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                        if showRegular || showN5 {
                            Button("进入片假名单元") {
                                appState.openStudy(.katakanaHome)
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        } else {
                            Button("进入片假名单元") {
                                appState.openStudy(.katakanaHome)
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                        }
                    }
                }

                if showStarter {
                    CurvePanel {
                        Text("起步期课程")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        Text("从短对话开始，练习逐句听写和替换表达。")
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                        if study.katakanaEligible {
                            Button("进入起步期") {
                                appState.openStudy(.starterLesson)
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        } else {
                            Button("进入起步期") {
                                appState.openStudy(.starterLesson)
                            }
                            .buttonStyle(CurvePrimaryButtonStyle())
                        }
                        if progress.kanaGraduated {
                            Button("起步课复习") {
                                appState.openStudy(.starterReview(focus: nil))
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        }
                    }
                }

                if progress.kanaGraduated && !showStarter {
                    Text("起步课暂未开放。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                }

                if !progress.kanaGraduated {
                    KanaPlanCard(
                        study: study,
                        minutes: minutes,
                        katakana: false,
                        busy: starting,
                        onOpenSettings: { appState.selectedTab = .settings },
                        onStart: { isExit in
                            Task { await startKana(exit: isExit) }
                        }
                    )
                }

                if showActivity, let todayActivity {
                    CurvePanel {
                        HStack {
                            Text("今日学习量")
                                .font(.system(size: 18, weight: .semibold))
                                .foregroundStyle(CurveTheme.ink)
                            Spacer()
                            Button("看学习日历") {
                                appState.selectedTab = .progress
                            }
                            .buttonStyle(.plain)
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.accent)
                            .underline()
                        }

                        HStack(spacing: 10) {
                            CurveMetricTile(title: "初练知识点", value: "\(todayActivity.newItems) 个")
                            CurveMetricTile(title: "已作答", value: "\(todayActivity.answers) 题")
                            CurveMetricTile(title: "其中复习", value: "\(todayActivity.reviews) 题")
                        }
                    }
                }
            }

            if !errorMessage.isEmpty {
                CurveErrorBanner(message: errorMessage, reloadLabel: "重新加载") {
                    Task { await load() }
                }
            }
        }
        .refreshable {
            await load()
        }
        .task(id: appState.refreshToken) {
            await load()
        }
    }

    private func phaseSummary(for progress: KanaProgress) -> String {
        if progress.kanaGraduated { return "假名入门已完成" }
        if progress.exitPassed { return "已通过平假名阶段测试" }
        return "平假名 · 已认识 \(progress.recognitionVerified) / \(progress.total)"
    }

    private func load() async {
        loading = true
        errorMessage = ""
        defer { loading = false }
        do {
            let state: KanaStudyState = try await appState.api.get("/study")
            study = state
            if showActivity {
                let act: TodayActivityResponse = try await appState.api.get("/progress?view=today")
                todayActivity = act.today
            } else {
                todayActivity = nil
            }
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }

    private func startKana(exit: Bool) async {
        starting = true
        errorMessage = ""
        defer { starting = false }
        do {
            var body: [String: Any] = ["action": "start"]
            if exit { body["mode"] = "exit" }
            let result: KanaStudyResult = try await appState.api.post("/study", body: body)
            study = result.state
            if result.state.lesson?.question != nil && !result.state.progress.kanaGraduated {
                appState.openStudy(.hiraganaLesson(result.state))
            }
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }
}

struct KanaPlanCard: View {
    let study: KanaStudyState
    let minutes: Int
    let katakana: Bool
    let busy: Bool
    let onOpenSettings: () -> Void
    let onStart: (Bool) -> Void

    private var active: Bool { study.lesson?.question != nil }
    private var canBegin: Bool { active || study.due > 0 || (!study.dailyCompleted && study.newItems > 0) }
    private var heading: String { katakana || !study.progress.exitPassed ? "今天这一节" : "平假名复习" }
    private var isPrimary: Bool { katakana || !study.starterEnabled || !study.progress.exitPassed }
    private var exitLabel: String { katakana ? "片假名入门验证" : "平假名阶段测试" }

    private var startLabel: String {
        if active {
            if study.lesson?.mode == "exit" {
                return katakana ? "继续入门验证" : "继续阶段测试"
            }
            return "继续学习"
        }
        if study.due > 0 && (study.dailyCompleted || study.newItems == 0) {
            return "开始复习"
        }
        return "开始学习"
    }

    var body: some View {
        CurvePanel {
            HStack(alignment: .firstTextBaseline) {
                Text(heading)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Spacer()
                Button("每日安排 \(minutes) 分钟", action: onOpenSettings)
                    .buttonStyle(.plain)
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.accent)
                    .underline()
            }

            HStack(spacing: 10) {
                CurveMetricTile(title: "待复习", value: "\(study.due) 项")
                CurveMetricTile(title: "可新学", value: "\(study.newItems) 个")
            }

            if canBegin {
                if isPrimary {
                    Button(busy ? "请稍等…" : startLabel) { onStart(false) }
                        .buttonStyle(CurvePrimaryButtonStyle())
                        .disabled(busy)
                } else {
                    Button(busy ? "请稍等…" : startLabel) { onStart(false) }
                        .buttonStyle(CurveSecondaryButtonStyle())
                        .disabled(busy)
                }
            } else {
                Text(study.dailyCompleted ? "今天这一节已完成。" : "今天暂时没有要练的字。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            if study.progress.levelReady && !study.progress.exitPassed && !active {
                Button(exitLabel) { onStart(true) }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy)
                Text("20 题中答对至少 18 题即可通过。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
    }
}
