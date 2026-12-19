import SwiftUI

struct ProfileSetupView: View {
    @Environment(AppState.self) private var appState

    var body: some View {
        CurvePageContainer(maxWidth: 480) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Curve")
                    .font(CurveTheme.brandFont)
                    .foregroundStyle(CurveTheme.accent)
                Text("学习安排")
                    .font(.system(size: 32, weight: .bold))
                    .foregroundStyle(CurveTheme.ink)
                Text("选择学习起点和每天可以投入的时间。")
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.muted)
            }

            ProfileFormSection(existingProfile: nil)

            Button("退出账号") {
                Task { await appState.logout() }
            }
            .buttonStyle(CurveMinimalButtonStyle())
            .disabled(appState.busy)
        }
    }
}

struct ProfileFormSection: View {
    @Environment(AppState.self) private var appState
    let existingProfile: Profile?
    var onSaved: (() -> Void)? = nil

    @State private var selectedStartingLevel: LearningStartingLevel? = nil
    @State private var selectedSupplementalLevels: Set<LearningStartingLevel> = []
    @State private var selectedGoals: Set<String> = []
    @State private var minutesText: String = "10"
    @State private var domainsText: String = ""
    @State private var includeAdvancedElectives: Bool = false
    @State private var showLearningActivity: Bool = false
    @State private var errorMessage: String = ""
    @State private var savedBanner: Bool = false
    @State private var initialized: Bool = false

    private let minutePresets = [10, 15, 20, 30]
    private let allSupplementalCandidates: [LearningStartingLevel] = [.N5, .N4, .N3, .N2]

    private var currentLevel: LearningStartingLevel? {
        existingProfile?.effectiveStartingLevel
    }

    private var supplementChoices: [LearningStartingLevel] {
        let activeStart = selectedStartingLevel ?? currentLevel
        return allSupplementalCandidates.filter { LearningStartingLevel.isSupplementalLevel(activeStart, $0) }
    }

    var body: some View {
        CurvePanel {
            VStack(alignment: .leading, spacing: 8) {
                Text("学习起点")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Text("调整起点会影响后续的新学安排。已开始的课程会保留进度。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
                VStack(spacing: 8) {
                    ForEach(LearningStartingLevel.allCases) { level in
                        let selected = selectedStartingLevel == level
                        Button {
                            selectedStartingLevel = level
                            errorMessage = ""
                            savedBanner = false
                        } label: {
                            HStack(spacing: 8) {
                                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                                    .font(.system(size: 15))
                                Text(level.label)
                                    .font(.system(size: 15))
                                Spacer()
                            }
                            .foregroundStyle(selected ? CurveTheme.accent : CurveTheme.ink)
                            .padding(.horizontal, 14)
                            .frame(minHeight: 44)
                            .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(selected ? CurveTheme.accentTint : CurveTheme.paper))
                            .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(selected ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                        .disabled(appState.busy)
                    }
                }
            }

            if existingProfile != nil && !supplementChoices.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("补学课程")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    HStack(spacing: 8) {
                        ForEach(supplementChoices) { level in
                            let checked = selectedSupplementalLevels.contains(level)
                            Button {
                                if checked {
                                    selectedSupplementalLevels.remove(level)
                                } else {
                                    selectedSupplementalLevels.insert(level)
                                }
                                savedBanner = false
                            } label: {
                                HStack(spacing: 6) {
                                    Image(systemName: checked ? "checkmark.square.fill" : "square")
                                        .font(.system(size: 14))
                                    Text(level.rawValue)
                                        .font(.system(size: 15, weight: checked ? .semibold : .regular))
                                }
                                .foregroundStyle(checked ? CurveTheme.accent : CurveTheme.ink)
                                .padding(.horizontal, 12)
                                .frame(minHeight: 42)
                                .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(checked ? CurveTheme.accentTint : CurveTheme.paper))
                                .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(checked ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                            .disabled(appState.busy)
                        }
                    }
                    Text("关闭某一级后，将暂停该级新学、续做和复习。重新开启可接着学。")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    Text("学习目的")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    Text("可多选")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                }

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 86), spacing: 8)], spacing: 8) {
                    ForEach(LearningGoal.allCases) { goal in
                        let checked = selectedGoals.contains(goal.rawValue)
                        Button {
                            if checked {
                                selectedGoals.remove(goal.rawValue)
                            } else {
                                selectedGoals.insert(goal.rawValue)
                            }
                            savedBanner = false
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: checked ? "checkmark.circle.fill" : "circle")
                                    .font(.system(size: 14))
                                Text(goal.label)
                                    .font(.system(size: 15))
                            }
                            .foregroundStyle(checked ? CurveTheme.accent : CurveTheme.ink)
                            .frame(maxWidth: .infinity)
                            .frame(minHeight: 42)
                            .background(Capsule().fill(checked ? CurveTheme.accentTint : CurveTheme.paper))
                            .overlay(Capsule().stroke(checked ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                        .disabled(appState.busy)
                    }
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("每天学习时间（分钟）")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                HStack(spacing: 8) {
                    ForEach(minutePresets, id: \.self) { preset in
                        let selected = minutesText.trimmingCharacters(in: .whitespaces) == String(preset)
                        Button("\(preset) 分钟") {
                            minutesText = String(preset)
                            savedBanner = false
                        }
                        .font(.system(size: 13, weight: selected ? .semibold : .regular))
                        .foregroundStyle(selected ? CurveTheme.accent : CurveTheme.ink)
                        .frame(maxWidth: .infinity, minHeight: 38)
                        .background(RoundedRectangle(cornerRadius: 8).fill(selected ? CurveTheme.accentTint : CurveTheme.paper))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(selected ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                        .buttonStyle(.plain)
                        .disabled(appState.busy)
                    }
                }
                TextField("10", text: $minutesText)
                    #if os(iOS)
                    .keyboardType(.numberPad)
                    #endif
                    .textFieldStyle(.plain)
                    .padding(.horizontal, 12)
                    .frame(minHeight: 46)
                    .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(CurveTheme.paper))
                    .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(CurveTheme.line, lineWidth: 1))
                    .disabled(appState.busy)
                    .onChange(of: minutesText) { _, _ in savedBanner = false }
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("感兴趣的话题")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                TextField("如料理、旅行", text: $domainsText)
                    .textFieldStyle(.plain)
                    .padding(.horizontal, 12)
                    .frame(minHeight: 46)
                    .background(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).fill(CurveTheme.paper))
                    .overlay(RoundedRectangle(cornerRadius: CurveTheme.controlRadius).stroke(CurveTheme.line, lineWidth: 1))
                    .disabled(appState.busy)
                Text("可选，多个话题用逗号或顿号隔开。")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }

            if existingProfile != nil {
                Toggle(isOn: $includeAdvancedElectives) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("学习 N2、N1 选修词汇")
                            .font(.system(size: 15, weight: .medium))
                            .foregroundStyle(CurveTheme.ink)
                        Text("核心课完成后可开始选修。关闭会暂停选修新课和后续复习，已学进度保留。")
                            .font(.system(size: 13))
                            .foregroundStyle(CurveTheme.muted)
                    }
                }
                .tint(CurveTheme.accent)
                .disabled(appState.busy)

                Toggle(isOn: $showLearningActivity) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("显示学习日历和今日记录")
                            .font(.system(size: 15, weight: .medium))
                            .foregroundStyle(CurveTheme.ink)
                        Text("在「今日」和「进度」页展示每日作答量与 365 天日历")
                            .font(.system(size: 13))
                            .foregroundStyle(CurveTheme.muted)
                    }
                }
                .tint(CurveTheme.accent)
                .disabled(appState.busy)
            }

            Button(appState.busy ? "正在保存…" : (existingProfile != nil ? "保存" : "进入今日")) {
                save()
            }
            .buttonStyle(CurvePrimaryButtonStyle())
            .disabled(appState.busy)

            if savedBanner {
                Text("设置已保存。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.correct)
            }

            if !errorMessage.isEmpty {
                Text(errorMessage)
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.incorrect)
            }
        }
        .onAppear {
            syncFromProfile()
        }
        .onChange(of: existingProfile) { _, _ in
            syncFromProfile(force: true)
        }
    }

    private func syncFromProfile(force: Bool = false) {
        if let profile = existingProfile {
            selectedStartingLevel = profile.effectiveStartingLevel
            selectedSupplementalLevels = Set(profile.supplementalLevels ?? [])
            selectedGoals = Set(profile.goals)
            minutesText = String(profile.minutes)
            domainsText = profile.domains.joined(separator: "、")
            includeAdvancedElectives = profile.includeAdvancedElectives == true
            showLearningActivity = profile.showLearningActivity
            initialized = true
        } else if !initialized || force {
            // New account: startingLevel MUST remain unselected until the learner actively chooses one.
            selectedStartingLevel = nil
            selectedSupplementalLevels = []
            selectedGoals = ["hobby"]
            minutesText = "10"
            domainsText = ""
            includeAdvancedElectives = false
            showLearningActivity = false
            initialized = true
        }
    }

    private func save() {
        errorMessage = ""
        savedBanner = false
        // Only require startingLevel on initial profile setup; legacy accounts without startingLevel may save other fields.
        if existingProfile == nil && selectedStartingLevel == nil {
            errorMessage = "请选择学习起点。"
            return
        }
        guard !selectedGoals.isEmpty else {
            errorMessage = "请至少选择一项学习目的。"
            return
        }
        guard let minutes = Int(minutesText.trimmingCharacters(in: .whitespaces)), (1...1440).contains(minutes) else {
            errorMessage = "每天学习时间需为 1 到 1440 之间的整数。"
            return
        }
        let separators = CharacterSet(charactersIn: ",，、")
        var seen = Set<String>()
        let domains = domainsText
            .components(separatedBy: separators)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty && seen.insert($0).inserted }

        let orderedGoals = LearningGoal.allCases.map(\.rawValue).filter { selectedGoals.contains($0) }
        var startingToSend: LearningStartingLevel? = nil
        var changeToSend: LearningStartingLevel? = nil
        if let picked = selectedStartingLevel, picked != currentLevel {
            if currentLevel != nil {
                changeToSend = picked
            } else {
                startingToSend = picked
            }
        }

        let activeSupplements: [LearningStartingLevel]? = (existingProfile != nil && !supplementChoices.isEmpty)
            ? supplementChoices.filter { selectedSupplementalLevels.contains($0) }
            : nil

        let payload = ProfileSavePayload(
            goals: orderedGoals,
            minutes: minutes,
            domains: Array(domains.prefix(12)),
            showLearningActivity: existingProfile != nil ? showLearningActivity : false,
            includeAdvancedElectives: existingProfile != nil ? includeAdvancedElectives : nil,
            supplementalLevels: activeSupplements,
            startingLevel: startingToSend,
            changeStartingLevel: changeToSend
        )

        Task {
            do {
                try await appState.saveProfile(payload)
                savedBanner = true
                onSaved?()
            } catch {
                appState.handlePossibleAuthError(error)
                errorMessage = error.localizedDescription
            }
        }
    }
}
