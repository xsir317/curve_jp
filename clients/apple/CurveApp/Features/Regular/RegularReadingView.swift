import SwiftUI

struct RegularReadingView: View {
    @Environment(AppState.self) private var appState
    let onExit: () -> Void

    @State private var state: RegularReadingState?
    @State private var practice: RegularPracticeState?
    @State private var busy: Bool = false
    @State private var practiceBusy: Bool = false
    @State private var errorMessage: String = ""
    @State private var showKana: Bool = false
    @State private var productionInput: String = ""
    @State private var followupInput: String = ""
    @State private var pollTask: Task<Void, Never>?

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(exitTitle: "返回今日", title: "常规期阅读", disabled: busy, onExit: {
                pollTask?.cancel()
                onExit()
            })

            CurvePageContainer {
                if state == nil && errorMessage.isEmpty {
                    CurvePanel {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("正在加载阅读材料…").foregroundStyle(CurveTheme.muted)
                        }
                    }
                }

                if !errorMessage.isEmpty {
                    CurveErrorBanner(message: errorMessage, reloadLabel: "重新加载") {
                        Task { await load() }
                    }
                }

                if let state {
                    if state.phase == "active", let lesson = state.lesson {
                        activeLessonView(lesson)
                    } else {
                        idleOrSummaryView(state)
                    }
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .task {
            await load()
        }
        .onChange(of: state?.phase) { _, phase in
            if phase == "preparing" {
                startPolling()
            } else {
                pollTask?.cancel()
            }
        }
        .onChange(of: state?.lesson?.id) { _, lessonId in
            if let lessonId {
                Task { await loadPractice(lessonId: lessonId) }
            }
        }
        .onDisappear {
            pollTask?.cancel()
        }
    }

    @ViewBuilder
    private func activeLessonView(_ lesson: RegularReadingLesson) -> some View {
        CurvePanel {
            Text("材料原文")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            ForEach(Array(lesson.lines.enumerated()), id: \.offset) { _, line in
                Text(line.text)
                    .font(CurveTheme.japaneseFont(size: 21))
                    .foregroundStyle(CurveTheme.ink)
                    .lineSpacing(8)
            }
            if lesson.lines.contains(where: { $0.text != $0.reading }) {
                DisclosureGroup("查看假名", isExpanded: $showKana) {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(Array(lesson.lines.enumerated()), id: \.offset) { _, line in
                            Text(line.reading)
                                .font(CurveTheme.japaneseFont(size: 16))
                                .foregroundStyle(CurveTheme.muted)
                        }
                    }
                    .padding(.top, 6)
                }
                .tint(CurveTheme.accent)
            }
        }

        // Comprehension questions
        let unanswered = lesson.comprehension.firstIndex(where: { $0.selected == nil })
        let visibleCount = unanswered.map { $0 + 1 } ?? lesson.comprehension.count
        CurvePanel {
            Text("理解题")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            ForEach(0..<visibleCount, id: \.self) { idx in
                let q = lesson.comprehension[idx]
                VStack(alignment: .leading, spacing: 10) {
                    Text("第 \(idx + 1) 题")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(CurveTheme.muted)
                    Text(q.prompt)
                        .font(.system(size: 16))
                        .foregroundStyle(CurveTheme.ink)
                    if q.selected == nil {
                        ForEach(q.options) { opt in
                            Button(opt.label) {
                                submitReading([
                                    "action": "answer",
                                    "lessonId": lesson.id,
                                    "index": idx,
                                    "optionId": opt.id,
                                ])
                            }
                            .buttonStyle(CurveSecondaryButtonStyle())
                            .disabled(busy)
                        }
                    } else {
                        let correctLabel = q.options.first(where: { $0.id == q.correctOption })?.label ?? ""
                        Text("\(q.correct == true ? "答对了" : "正确答案") · \(correctLabel)")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(q.correct == true ? CurveTheme.correct : CurveTheme.incorrect)
                    }
                }
                if idx + 1 < visibleCount {
                    Divider().overlay(CurveTheme.line)
                }
            }
        }

        // Optional follow-up question panel
        if let followup = practice?.followup {
            CurvePanel {
                Text("问一下")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Text("关于「\(followup.topic)」")
                    .font(CurveTheme.japaneseFont(size: 16))
                    .foregroundStyle(CurveTheme.muted)
                if let ans = followup.answer {
                    Text(ans)
                        .font(.system(size: 15))
                        .foregroundStyle(CurveTheme.ink)
                        .lineSpacing(4)
                } else {
                    TextField("输入你的问题", text: $followupInput, axis: .vertical)
                        .lineLimit(2...4)
                        .textFieldStyle(.plain)
                        .padding(10)
                        .background(RoundedRectangle(cornerRadius: 8).fill(CurveTheme.paper))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(CurveTheme.line, lineWidth: 1))
                        .disabled(practiceBusy)
                    Button(practiceBusy ? "正在查看讲解…" : "提交问题") {
                        submitPractice(action: "followup", lessonId: lesson.id, input: followupInput)
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(practiceBusy || followupInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }

        // Production prompt & Complete reading
        if lesson.step == "practice" {
            CurvePanel {
                if let prompt = lesson.productionPrompt {
                    Text("试着用日语回答")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    Text(prompt)
                        .font(.system(size: 15))
                        .foregroundStyle(CurveTheme.ink)
                }

                if let prod = practice?.production {
                    if prod.step == "reviewed" {
                        if let hint = prod.hint {
                            Text(hint).font(.system(size: 15)).foregroundStyle(CurveTheme.ink)
                        }
                        if let ref = prod.reference {
                            Text("参考答案 \(ref.text)")
                                .font(CurveTheme.japaneseFont(size: 17, weight: .medium))
                                .foregroundStyle(CurveTheme.accent)
                        }
                        if let exp = prod.explanation {
                            Text(exp).font(.system(size: 14)).foregroundStyle(CurveTheme.muted)
                        }
                    } else {
                        if prod.step == "revision", let hint = prod.hint {
                            Text(hint)
                                .font(.system(size: 15))
                                .foregroundStyle(CurveTheme.accent)
                        }
                        TextField(prod.step == "revision" ? "修改一次" : "你的日语答案", text: $productionInput, axis: .vertical)
                            .font(CurveTheme.japaneseFont(size: 17))
                            .lineLimit(2...4)
                            .textFieldStyle(.plain)
                            .padding(10)
                            .background(RoundedRectangle(cornerRadius: 8).fill(CurveTheme.paper))
                            .overlay(RoundedRectangle(cornerRadius: 8).stroke(CurveTheme.line, lineWidth: 1))
                            .disabled(practiceBusy)
                        Button(practiceBusy ? "正在批改…" : (prod.step == "revision" ? "提交修改" : "提交答案")) {
                            submitPractice(action: prod.step, lessonId: lesson.id, input: productionInput)
                        }
                        .buttonStyle(CurveSecondaryButtonStyle())
                        .disabled(practiceBusy || productionInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }

                Button("完成阅读") {
                    submitReading(["action": "complete", "lessonId": lesson.id])
                }
                .buttonStyle(CurvePrimaryButtonStyle())
                .disabled(busy || practiceBusy)
            }
        }
    }

    private func idleOrSummaryView(_ state: RegularReadingState) -> some View {
        CurvePanel {
            if ["idle", "ready", "failed"].contains(state.phase) {
                Button("先复习词汇和句型") {
                    appState.openStudy(.starterReview(focus: nil))
                }
                .buttonStyle(CurveSecondaryButtonStyle())
            }

            switch state.phase {
            case "preparing":
                HStack(spacing: 10) {
                    ProgressView()
                    Text("正在准备材料。可以稍后回来查看。")
                        .font(.system(size: 15))
                        .foregroundStyle(CurveTheme.muted)
                }
            case "ready":
                Button(busy ? "请稍等…" : "开始阅读") {
                    submitReading(["action": "start"])
                }
                .buttonStyle(CurvePrimaryButtonStyle())
                .disabled(busy)
            default:
                Text(phaseMessage(state.phase))
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.ink)
            }

            if let summary = state.summary {
                Divider().overlay(CurveTheme.line)
                Text("今日小结")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                CurveMetricTile(title: "阅读理解", value: "\(summary.comprehension.correct) / \(summary.comprehension.answered) 题答对")
                if !summary.introduced.isEmpty { summaryList("今日引入", summary.introduced) }
                if !summary.verified.isEmpty { summaryList("已通过验证", summary.verified) }
                if !summary.missedReviews.isEmpty { summaryList("到期复习中答错", summary.missedReviews) }
                if !summary.help.isEmpty { summaryList("求助过", summary.help) }
            }

            if state.phase == "idle" || state.phase == "failed" {
                Button(state.phase == "failed" ? "重试准备材料" : "准备材料") {
                    submitReading(["action": "prepare"])
                }
                .buttonStyle(CurvePrimaryButtonStyle())
                .disabled(busy)
            }

            Button("固定听读与回放") {
                appState.openStudy(.fixedListening)
            }
            .buttonStyle(CurveSecondaryButtonStyle())
        }
    }

    private func summaryList(_ label: String, _ items: [String]) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.system(size: 13)).foregroundStyle(CurveTheme.muted)
            Text(items.joined(separator: "、")).font(.system(size: 15)).foregroundStyle(CurveTheme.ink)
        }
    }

    private func phaseMessage(_ phase: String) -> String {
        switch phase {
        case "locked": return "完成起步期课程后开放。"
        case "unavailable": return "阅读材料暂不可用。"
        case "idle": return "准备好材料后，就可以开始阅读。"
        case "failed": return "这次未能准备好材料。请稍等片刻再试。"
        case "done": return "今天的阅读已完成。"
        default: return phase
        }
    }

    private func load() async {
        busy = true
        errorMessage = ""
        defer { busy = false }
        do {
            let res: RegularReadingState = try await appState.api.get("/regular-material")
            state = res
            if let lessonId = res.lesson?.id {
                await loadPractice(lessonId: lessonId)
            }
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }

    private func loadPractice(lessonId: String) async {
        practice = try? await appState.api.get("/regular-practice?lesson=\(lessonId)")
    }

    private func startPolling() {
        pollTask?.cancel()
        pollTask = Task {
            for _ in 0..<90 {
                try? await Task.sleep(nanoseconds: 3_000_000_000)
                if Task.isCancelled { return }
                do {
                    let res: RegularReadingState = try await appState.api.get("/regular-material")
                    state = res
                    if res.phase != "preparing" { return }
                } catch {
                    errorMessage = error.localizedDescription
                    return
                }
            }
            errorMessage = "材料仍在准备。可以刷新状态或稍后回来。"
        }
    }

    private func submitReading(_ body: [String: Any]) {
        guard !busy else { return }
        busy = true
        errorMessage = ""
        Task {
            defer { busy = false }
            do {
                let res: RegularReadingState = try await appState.api.post("/regular-material", body: body)
                state = res
                if let lessonId = res.lesson?.id {
                    await loadPractice(lessonId: lessonId)
                }
            } catch {
                appState.handlePossibleAuthError(error)
                errorMessage = error.localizedDescription
            }
        }
    }

    private func submitPractice(action: String, lessonId: String, input: String) {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !practiceBusy else { return }
        practiceBusy = true
        errorMessage = ""
        Task {
            defer { practiceBusy = false }
            do {
                let updated: RegularPracticeState = try await appState.api.post("/regular-practice", body: [
                    "action": action,
                    "lessonId": lessonId,
                    "input": String(trimmed.prefix(240)),
                ])
                practice = updated
                if action == "followup" { followupInput = "" }
                else { productionInput = "" }
            } catch {
                appState.handlePossibleAuthError(error)
                errorMessage = error.localizedDescription
            }
        }
    }
}
