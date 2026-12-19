import SwiftUI

struct ProgressOverviewView: View {
    @Environment(AppState.self) private var appState

    @State private var overview: LearningOverview?
    @State private var replays: [StarterReplayState.Item]?
    @State private var errorMessage: String = ""
    @State private var loading: Bool = false

    private var showActivity: Bool { appState.account?.profile?.showLearningActivity == true }

    var body: some View {
        CurvePageContainer {
            if loading && overview == nil {
                CurvePanel {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text("正在加载学习进度…").foregroundStyle(CurveTheme.muted)
                    }
                }
            } else if !errorMessage.isEmpty {
                CurveErrorBanner(message: errorMessage, reloadLabel: "重新加载") {
                    Task { await load() }
                }
            } else if let overview {
                let formalLevel = overview.formalStudyLevel
                let showBeginnerProgress = formalLevel == nil

                VStack(alignment: .leading, spacing: 4) {
                    Text("进度")
                        .font(.system(size: 32, weight: .bold))
                        .foregroundStyle(CurveTheme.ink)
                    if showBeginnerProgress && (overview.n5.nextDue != nil || !overview.phases.kana.kanaGraduated) {
                        let nextLabel = overview.n5.nextDue.map(CurveDateFormatter.formatReviewTime) ?? "暂无"
                        Text("下次复习 \(nextLabel)")
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                    }
                }
                .padding(.bottom, 4)

                // Hiragana phase (hidden when formalStudyLevel is set)
                if showBeginnerProgress {
                    kanaPhaseCard(title: "假名入门", script: "平假名", exitName: "阶段测试", info: overview.phases.kana)
                }

                // Starter phase
                if showBeginnerProgress {
                    CurvePanel {
                        Text("起步课")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(CurveTheme.ink)
                        if let starter = overview.phases.starter, starter.eligible {
                            CurveMeter(label: "已完成课程", value: starter.completed, total: starter.total, suffix: " 课")
                        } else {
                            Text(overview.phases.starter != nil ? "完成平假名学习后开放。" : "待开放")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.muted)
                        }
                    }
                }

                // Katakana phase
                if showBeginnerProgress, let katakana = overview.phases.katakana {
                    kanaPhaseCard(title: "片假名入门", script: "片假名", exitName: "入门验证", info: katakana)
                }

                // Formal study dimensions (N5–N1 verified ability dimensions)
                if overview.formalStudy != nil || formalLevel != nil {
                    formalStudySection(overview.formalStudy, level: formalLevel)
                }

                // Activity heatmap calendar (when enabled)
                if showActivity {
                    ActivityCalendarCard(activity: overview.activity)
                }

                // Starter replay & handbook
                if showBeginnerProgress && overview.phases.starter?.eligible == true {
                    replaySection()
                    Button("打开起步手册") {
                        appState.openStudy(.starterConcepts(highlightId: nil))
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                }

                // Content categories + 五十音图 shortcut
                let visibleGroups: [ProgressGroup] = {
                    if formalLevel == .N5 {
                        return overview.n5.groups.filter { $0.id != "hiragana" && $0.id != "katakana" }
                    }
                    if showBeginnerProgress {
                        return overview.n5.groups.filter { group in
                            !(group.id == "hiragana" && overview.phases.kana.kanaGraduated)
                                && !(group.id == "katakana" && overview.phases.katakana?.kanaGraduated == true)
                        }
                    }
                    return []
                }()

                VStack(alignment: .leading, spacing: 12) {
                    Text(visibleGroups.isEmpty ? "工具与速查" : "按内容查看")
                        .font(.system(size: 19, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                        .padding(.top, 6)

                    ForEach(visibleGroups) { group in
                        ProgressCategoryCard(group: group) { dimension in
                            appState.openStudy(.starterReview(focus: dimension))
                        }
                    }

                    Button {
                        appState.openStudy(.kanaChartStandalone)
                    } label: {
                        CurvePanel {
                            HStack {
                                Text("五十音图")
                                    .font(.system(size: 16, weight: .semibold))
                                    .foregroundStyle(CurveTheme.ink)
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(CurveTheme.muted)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                }

                OutsideInputReminderView {
                    appState.selectedTab = .media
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

    private func formalStudySection(_ progress: FormalStudyProgress?, level: LearningStartingLevel?) -> some View {
        let dims = progress?.dimensions ?? []
        return CurvePanel {
            HStack(alignment: .firstTextBaseline) {
                Text(level.map { "\($0.rawValue) 课程能力" } ?? "正式课程能力")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Spacer()
                if !dims.isEmpty {
                    Text("已掌握 / 已评估")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                }
            }
            if dims.isEmpty {
                Text("完成正式课程练习后，这里会显示已评估的能力。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            } else {
                ForEach(dims) { item in
                    CurveMeter(label: item.dimension, value: item.mastered, total: item.assessed)
                }
            }
            if let cmp = progress?.comparison {
                Text("在两项能力都独立考过的 \(cmp.comparable) 项中，\(cmp.weakness)比\(cmp.strength)少掌握 \(cmp.fewer) 项。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.ink)
            }
        }
    }

    private func kanaPhaseCard(title: String, script: String, exitName: String, info: LearningOverview.Phases.KanaPhaseInfo) -> some View {
        CurvePanel {
            Text("\(title)\(info.kanaGraduated ? "已完成" : "")")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            CurveMeter(label: "\(script)认读已验证", value: info.recognitionVerified, total: info.total)
            CurveMeter(label: "\(script)听辨已验证", value: info.listeningVerified, total: info.total)
            if info.levelReady || info.exitPassed {
                Text("\(exitName) \(info.exitPassed ? "已通过" : "可参加")")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
    }

    private func replaySection() -> some View {
        CurvePanel {
            Text("回放对比")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            if let replays {
                if replays.isEmpty {
                    Text("在起步课完整听完一段对话后，可以回来重听。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                } else {
                    ForEach(replays) { item in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(item.title)
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(CurveTheme.ink)
                            Text("首次听完 \(CurveDateFormatter.formatShortDate(item.playedAt))")
                                .font(.system(size: 13))
                                .foregroundStyle(CurveTheme.muted)
                            CurveAudioControls(urls: item.audio, label: "重听\(item.title)")
                        }
                        .padding(.vertical, 4)
                    }
                }
            } else {
                Text("正在加载回放…")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
    }

    private func load() async {
        loading = true
        errorMessage = ""
        defer { loading = false }
        do {
            let result: LearningOverview = try await appState.api.get("/progress")
            overview = result
            if result.phases.starter?.eligible == true {
                if let replayRes: StarterReplayState = try? await appState.api.get("/starter-replay") {
                    replays = replayRes.replays
                } else {
                    replays = []
                }
            }
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }
}

private struct ActivityCalendarCard: View {
    let activity: LearningOverview.Activity
    @State private var selectedDate: String = ""

    private let weekLabels = ["一", "二", "三", "四", "五", "六", "日"]

    private var selectedDay: ActivityDay {
        activity.days.first(where: { $0.date == selectedDate }) ?? activity.today
    }

    private var weeks: [[ActivityDay?]] {
        guard let first = activity.days.first else { return [] }
        let df = DateFormatter()
        df.dateFormat = "yyyy-MM-dd"
        df.timeZone = TimeZone(secondsFromGMT: 0)
        let firstDate = df.date(from: first.date) ?? Date()
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: 0)!
        let weekday = cal.component(.weekday, from: firstDate) // 1=Sun, 2=Mon
        let mondayOffset = (weekday + 5) % 7

        var padded: [ActivityDay?] = Array(repeating: nil, count: mondayOffset)
        padded.append(contentsOf: activity.days.map { Optional($0) })
        while padded.count % 7 != 0 {
            padded.append(nil)
        }
        return stride(from: 0, to: padded.count, by: 7).map { Array(padded[$0..<($0 + 7)]) }
    }

    var body: some View {
        CurvePanel {
            HStack {
                Text("学习日历")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Spacer()
                Text("最近 \(activity.days.count) 天")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }

            HStack(alignment: .top, spacing: 6) {
                VStack(spacing: 3) {
                    ForEach(weekLabels, id: \.self) { label in
                        Text(label)
                            .font(.system(size: 10))
                            .foregroundStyle(CurveTheme.muted)
                            .frame(width: 14, height: 12)
                    }
                }

                ScrollViewReader { proxy in
                    ScrollView(.horizontal, showsIndicators: false) {
                        LazyHStack(spacing: 3) {
                            ForEach(Array(weeks.enumerated()), id: \.offset) { wIndex, week in
                                VStack(spacing: 3) {
                                    ForEach(0..<7, id: \.self) { dIndex in
                                        if let day = week[dIndex] {
                                            let isSelected = day.date == selectedDay.date
                                            RoundedRectangle(cornerRadius: 2.5)
                                                .fill(CurveTheme.heatColor(for: day.intensity))
                                                .frame(width: 12, height: 12)
                                                .overlay(
                                                    RoundedRectangle(cornerRadius: 2.5)
                                                        .stroke(isSelected ? CurveTheme.ink : Color.clear, lineWidth: 1.5)
                                                )
                                                .onTapGesture {
                                                    selectedDate = day.date
                                                }
                                        } else {
                                            Color.clear.frame(width: 12, height: 12)
                                        }
                                    }
                                }
                                .id(wIndex)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                    .onAppear {
                        if let lastIdx = weeks.indices.last {
                            proxy.scrollTo(lastIdx, anchor: .trailing)
                        }
                    }
                }
            }

            HStack(spacing: 4) {
                Spacer()
                Text("作答少").font(.system(size: 11)).foregroundStyle(CurveTheme.muted)
                ForEach(0..<5, id: \.self) { level in
                    RoundedRectangle(cornerRadius: 2)
                        .fill(CurveTheme.heatColor(for: level))
                        .frame(width: 11, height: 11)
                }
                Text("多").font(.system(size: 11)).foregroundStyle(CurveTheme.muted)
            }

            Divider().overlay(CurveTheme.line)

            Text(CurveDateFormatter.formatCalendarDay(selectedDay.date))
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)

            HStack(spacing: 10) {
                CurveMetricTile(title: "初练知识点", value: "\(selectedDay.newItems) 个")
                CurveMetricTile(title: "已作答", value: "\(selectedDay.answers) 题")
                CurveMetricTile(title: "其中复习", value: "\(selectedDay.reviews) 题")
            }
        }
        .onAppear {
            if selectedDate.isEmpty {
                selectedDate = activity.today.date
            }
        }
    }
}

private struct ProgressCategoryCard: View {
    let group: ProgressGroup
    let onPracticeDimension: (String) -> Void

    @State private var expanded: Bool = false
    @State private var selectedState: String = "learning"
    @State private var page: Int = 0

    private let pageSize = 24
    private let statusOrder = [
        ("mastered", "已掌握"),
        ("learning", "已学待掌握"),
        ("unlearned", "未学习"),
        ("unavailable", "待开放评估"),
    ]

    private var fullyUnavailable: Bool {
        group.total > 0 && group.unavailable == group.total
    }

    private var filteredItems: [ProgressGroup.Item] {
        group.items.filter { $0.state == selectedState }
    }

    private var pageCount: Int {
        max(1, Int(ceil(Double(filteredItems.count) / Double(pageSize))))
    }

    var body: some View {
        CurvePanel {
            DisclosureGroup(isExpanded: $expanded) {
                VStack(alignment: .leading, spacing: 12) {
                    if !fullyUnavailable {
                        ForEach(group.dimensions) { dim in
                            CurveMeter(label: dim.label, value: dim.mastered, total: dim.total)
                        }
                    }

                    if let wp = group.wordPractice {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("在可同时验证的词里，\(wp.dimension)比\(wp.comparedWith)少掌握 \(wp.fewer) 个义项。")
                                .font(.system(size: 14))
                                .foregroundStyle(CurveTheme.ink)
                            Button("练习\(wp.dimension)") {
                                onPracticeDimension(wp.dimension)
                            }
                            .buttonStyle(CurveMinimalButtonStyle())
                        }
                    }

                    if fullyUnavailable {
                        Text("下列条目来自课程参考清单，独立掌握评估待开放。")
                            .font(.system(size: 13))
                            .foregroundStyle(CurveTheme.muted)
                    } else {
                        let visibleStatuses = statusOrder.filter { $0.0 != "unavailable" || group.unavailable > 0 }
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(visibleStatuses, id: \.0) { code, label in
                                    let active = selectedState == code
                                    Button {
                                        selectedState = code
                                        page = 0
                                    } label: {
                                        HStack(spacing: 4) {
                                            Text(label)
                                            Text("\(group.count(for: code))").fontWeight(.bold)
                                        }
                                        .font(.system(size: 13))
                                        .foregroundStyle(active ? CurveTheme.accent : CurveTheme.ink)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 7)
                                        .background(Capsule().fill(active ? CurveTheme.accentTint : CurveTheme.paper))
                                        .overlay(Capsule().stroke(active ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    if filteredItems.isEmpty {
                        Text("暂无条目。")
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                    } else {
                        let clampedPage = min(page, pageCount - 1)
                        let start = clampedPage * pageSize
                        let end = min(filteredItems.count, start + pageSize)
                        let slice = Array(filteredItems[start..<end])

                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 110), spacing: 8)], spacing: 8) {
                            ForEach(slice) { item in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.label)
                                        .font(CurveTheme.japaneseFont(size: 16, weight: .medium))
                                        .foregroundStyle(CurveTheme.ink)
                                    if let detail = item.detail, !detail.isEmpty {
                                        Text(detail)
                                            .font(.system(size: 12))
                                            .foregroundStyle(CurveTheme.muted)
                                            .lineLimit(1)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(8)
                                .background(RoundedRectangle(cornerRadius: 8).fill(CurveTheme.paper))
                            }
                        }

                        if pageCount > 1 {
                            HStack {
                                Button("上一页") { page = max(0, clampedPage - 1) }
                                    .buttonStyle(CurveMinimalButtonStyle())
                                    .disabled(clampedPage == 0)
                                Spacer()
                                Text("\(clampedPage + 1) / \(pageCount) 页")
                                    .font(.system(size: 13))
                                    .foregroundStyle(CurveTheme.muted)
                                Spacer()
                                Button("下一页") { page = min(pageCount - 1, clampedPage + 1) }
                                    .buttonStyle(CurveMinimalButtonStyle())
                                    .disabled(clampedPage + 1 >= pageCount)
                            }
                        }
                    }
                }
                .padding(.top, 10)
            } label: {
                HStack {
                    Text(group.label)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    Spacer()
                    Text(fullyUnavailable ? "待开放评估" : "\(group.mastered) / \(group.total) 已掌握")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                }
            }
            .tint(CurveTheme.accent)
        }
        .onAppear {
            let preferred = ["learning", "unlearned", "mastered", "unavailable"].first { group.count(for: $0) > 0 } ?? "unlearned"
            selectedState = preferred
        }
    }
}
