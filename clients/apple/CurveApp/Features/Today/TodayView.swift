import SwiftUI

enum KanaStartMode: String {
    case daily = "daily"
    case exit = "exit"
    case extraReview = "extra-review"
}

struct TodayView: View {
    @Environment(AppState.self) private var appState

    @State private var study: KanaStudyState?
    @State private var todayActivity: ActivityDay?
    @State private var errorMessage: String = ""
    @State private var loading: Bool = false
    @State private var starting: Bool = false

    private var minutes: Int { appState.account?.profile?.minutes ?? 10 }
    private var showActivity: Bool { appState.account?.profile?.showLearningActivity == true }
    private var startingLevel: LearningStartingLevel? { appState.account?.profile?.effectiveStartingLevel }
    private var supplementalLevels: Set<LearningStartingLevel> {
        Set(appState.account?.profile?.supplementalLevels ?? [])
    }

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
                let exhausted = study.kanaBudget?.exhausted == true
                let advancedStart = LearningStartingLevel.startsAtOrAbove(startingLevel, .N5)
                let directStart = LearningStartingLevel.startsAtOrAbove(startingLevel, .N4)
                let showStarter = !directStart && study.starterEnabled && progress.exitPassed
                let showStarterReview = study.starterReviewEnabled ?? progress.kanaGraduated
                let showRegular = (study.regularMaterialEnabled == true) && study.katakanaEligible

                let enabledCourses: [CourseLevel] = [
                    study.n4StudyEnabled == true ? .n4 : nil,
                    study.n3StudyEnabled == true ? .n3 : nil,
                    study.n2StudyEnabled == true ? .n2 : nil,
                    study.n1StudyEnabled == true ? .n1 : nil,
                ].compactMap { $0 }

                let primaryCourses = enabledCourses.filter { $0.startingLevel == startingLevel }
                let higherCourses = enabledCourses.filter { course in
                    guard course.startingLevel != startingLevel else { return false }
                    if directStart, let cLevel = course.startingLevel,
                       LearningStartingLevel.startsAtOrAbove(startingLevel, cLevel) {
                        return false
                    }
                    return true
                }
                let lowerCourses: [CourseLevel] = directStart
                    ? enabledCourses.filter { course in
                        guard let cLevel = course.startingLevel else { return false }
                        return LearningStartingLevel.isSupplementalLevel(startingLevel, cLevel)
                            && supplementalLevels.contains(cLevel)
                    }.reversed()
                    : []
                let lowerN5 = directStart && supplementalLevels.contains(.N5) && (study.n5StudyEnabled == true)
                let primaryN5 = advancedStart || progress.kanaGraduated
                let showPrimaryN5 = !directStart && (study.n5StudyEnabled == true) && primaryN5
                let showSecondaryN5 = !directStart && (study.n5StudyEnabled == true) && !showPrimaryN5

                VStack(alignment: .leading, spacing: 6) {
                    Text("今日")
                        .font(.system(size: 32, weight: .bold))
                        .foregroundStyle(CurveTheme.ink)
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(phaseSummary(for: progress, advancedStart: advancedStart))
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                        if directStart || primaryN5 {
                            Spacer(minLength: 8)
                            Button("每日安排 \(minutes) 分钟") {
                                appState.selectedTab = .settings
                            }
                            .buttonStyle(.plain)
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(CurveTheme.accent)
                            .underline()
                        }
                    }
                }
                .padding(.bottom, 4)

                // Formal today summary plan (N5–N1)
                if let formalToday = study.formalToday {
                    formalTodayPlanCard(plan: formalToday)
                }

                // Primary chosen course (N4 / N3 / N2 / N1)
                ForEach(primaryCourses, id: \.self) { level in
                    courseEntryCard(level: level, isPrimary: true)
                }

                // Primary N5 entry (for N5 starter or kana-graduated learner)
                if showPrimaryN5 {
                    n5EntryCard(isPrimary: true, readingEnabled: showRegular)
                }

                if showRegular {
                    CurvePanel {
                        Text("常规期阅读")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        if directStart || study.n5StudyEnabled == true {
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
                        if directStart || showRegular || study.n5StudyEnabled == true {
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
                        Text(exhausted ? "今天练到这里。想继续时，可以进入起步期。" : "从短对话开始，练习逐句听写和替换表达。")
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                        if directStart || exhausted || study.katakanaEligible {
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
                        if showStarterReview {
                            Button("起步课复习") {
                                appState.openStudy(.starterReview(focus: nil))
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                        }
                    }
                }

                if !directStart && progress.kanaGraduated && !showStarter {
                    Text("起步课暂未开放。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                }

                if !directStart && !progress.kanaGraduated {
                    KanaPlanCard(
                        study: study,
                        minutes: minutes,
                        katakana: false,
                        busy: starting,
                        onOpenSettings: { appState.selectedTab = .settings },
                        onOpenMedia: { appState.selectedTab = .media },
                        onStart: { mode in
                            Task { await startKana(mode: mode) }
                        }
                    )
                }

                if showSecondaryN5 {
                    n5EntryCard(isPrimary: false, readingEnabled: showRegular)
                }

                // Higher unlocked courses
                ForEach(higherCourses, id: \.self) { level in
                    courseEntryCard(level: level, isPrimary: false)
                }

                // Lower courses for active supplemental catch-up (compact left-aligned list)
                if !lowerCourses.isEmpty || lowerN5 {
                    CurvePanel {
                        Text("补学课程")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        VStack(spacing: 0) {
                            ForEach(Array(lowerCourses.enumerated()), id: \.element) { idx, level in
                                Button {
                                    appState.openStudy(.courseStudy(level))
                                } label: {
                                    HStack {
                                        Text(level.title)
                                            .font(.system(size: 16, weight: .medium))
                                            .foregroundStyle(CurveTheme.ink)
                                        Spacer()
                                        Text("›")
                                            .font(.system(size: 20))
                                            .foregroundStyle(CurveTheme.muted)
                                    }
                                    .frame(minHeight: 44)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                if idx + 1 < lowerCourses.count || lowerN5 {
                                    Divider().overlay(CurveTheme.line)
                                }
                            }
                            if lowerN5 {
                                Button {
                                    appState.openStudy(.n5Study(readingEnabled: showRegular))
                                } label: {
                                    HStack {
                                        Text("N5 日课")
                                            .font(.system(size: 16, weight: .medium))
                                            .foregroundStyle(CurveTheme.ink)
                                        Spacer()
                                        Text("›")
                                            .font(.system(size: 20))
                                            .foregroundStyle(CurveTheme.muted)
                                    }
                                    .frame(minHeight: 44)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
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

    private func formalTodayPlanCard(plan: FormalTodayPlan) -> some View {
        let rev = plan.review
        let reviewStatus: String = {
            if rev.sharedInProgress == true { return "有复习可以继续" }
            if rev.available > 0 { return "今日可复习 \(rev.available) 项" }
            if rev.extraAvailable == true { return "有到期内容可加练" }
            if rev.inProgress == true { return "有复习可以继续" }
            if rev.outstanding > 0 { return "\(rev.outstanding) 项到期，留待后续安排" }
            return "暂无待复习内容"
        }()
        let newStatus: String = {
            if plan.newStudyAvailable { return "今日有可新学内容" }
            if plan.lessonInProgress == true { return "有课程可以继续" }
            return "今日暂无可新学内容"
        }()
        let canOpenReview = rev.sharedInProgress == true || rev.available > 0 || rev.extraAvailable == true

        return CurvePanel {
            Text("正式课安排")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("复习").font(.system(size: 13)).foregroundStyle(CurveTheme.muted)
                    Text(reviewStatus).font(.system(size: 15, weight: .semibold)).foregroundStyle(CurveTheme.ink)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(CurveTheme.paper))

                VStack(alignment: .leading, spacing: 4) {
                    Text("新学").font(.system(size: 13)).foregroundStyle(CurveTheme.muted)
                    Text(newStatus).font(.system(size: 15, weight: .semibold)).foregroundStyle(CurveTheme.ink)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(CurveTheme.paper))
            }
            if canOpenReview {
                Button(rev.sharedInProgress == true ? "继续今日复习" : "查看今日复习") {
                    appState.openStudy(.courseStudy(.review))
                }
                .buttonStyle(CurvePrimaryButtonStyle())
            }
        }
    }

    private func courseEntryCard(level: CourseLevel, isPrimary: Bool) -> some View {
        CurvePanel {
            Text(level.title)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            if isPrimary {
                Button("进入 \(level.title)") {
                    appState.openStudy(.courseStudy(level))
                }
                .buttonStyle(CurvePrimaryButtonStyle())
            } else {
                Button("进入 \(level.title)") {
                    appState.openStudy(.courseStudy(level))
                }
                .buttonStyle(CurveSecondaryButtonStyle())
            }
        }
    }

    private func n5EntryCard(isPrimary: Bool, readingEnabled: Bool) -> some View {
        CurvePanel {
            Text("N5 日课")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            if isPrimary {
                Button("继续新学与复习") {
                    appState.openStudy(.n5Study(readingEnabled: readingEnabled))
                }
                .buttonStyle(CurvePrimaryButtonStyle())
            } else {
                Button("继续新学与复习") {
                    appState.openStudy(.n5Study(readingEnabled: readingEnabled))
                }
                .buttonStyle(CurveSecondaryButtonStyle())
            }
        }
    }

    private func phaseSummary(for progress: KanaProgress, advancedStart: Bool) -> String {
        if advancedStart, let level = startingLevel {
            return "学习起点 · \(level.rawValue)"
        }
        if progress.kanaGraduated { return "平假名入门已完成" }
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

    private func startKana(mode: KanaStartMode) async {
        starting = true
        errorMessage = ""
        defer { starting = false }
        do {
            var body: [String: Any] = ["action": "start"]
            if mode != .daily {
                body["mode"] = mode.rawValue
            }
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
    var onOpenMedia: (() -> Void)? = nil
    let onStart: (KanaStartMode) -> Void

    private var active: Bool { study.lesson?.question != nil }
    private var exhausted: Bool { study.kanaBudget?.exhausted == true }
    private var canBegin: Bool { active || (!exhausted && (study.due > 0 || (!study.dailyCompleted && study.newItems > 0))) }
    private var canStartExit: Bool { study.progress.levelReady && !study.progress.exitPassed && !active }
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
                    Button(busy ? "请稍等…" : startLabel) { onStart(.daily) }
                        .buttonStyle(CurvePrimaryButtonStyle())
                        .disabled(busy)
                } else {
                    Button(busy ? "请稍等…" : startLabel) { onStart(.daily) }
                        .buttonStyle(CurveSecondaryButtonStyle())
                        .disabled(busy)
                }
            } else if exhausted || study.dailyCompleted || !canStartExit {
                Text(exhausted ? "今天练到这里。" : study.dailyCompleted ? "今天这一节已完成。" : "今天暂时没有要练的字。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            if canStartExit {
                if canBegin {
                    Button(exitLabel) { onStart(.exit) }
                        .buttonStyle(CurveSecondaryButtonStyle())
                        .disabled(busy)
                } else {
                    Button(exitLabel) { onStart(.exit) }
                        .buttonStyle(CurvePrimaryButtonStyle())
                        .disabled(busy)
                }
                Text("20 题中答对至少 18 题即可通过。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }

            if !canBegin && exhausted && study.kanaBudget?.extraReviewAvailable == true {
                Button(busy ? "请稍等…" : "再练一组") { onStart(.extraReview) }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy)
            }

            if !canBegin && study.dailyCompleted && !katakana, let onOpenMedia {
                Button("看看日语影视推荐", action: onOpenMedia)
                    .buttonStyle(CurveSecondaryButtonStyle())
            }
        }
    }
}
