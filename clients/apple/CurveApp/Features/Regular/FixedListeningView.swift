import SwiftUI

struct FixedListeningView: View {
    @Environment(AppState.self) private var appState
    let onExit: () -> Void

    @State private var catalog: FixedListeningCatalog?
    @State private var busy: Bool = false
    @State private var errorMessage: String = ""

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(exitTitle: "返回", title: "固定听力", onExit: onExit)

            CurvePageContainer {
                if !errorMessage.isEmpty {
                    CurveErrorBanner(message: errorMessage, reloadLabel: "重新加载") {
                        Task { await load() }
                    }
                } else if catalog == nil {
                    CurvePanel {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("正在加载固定听力…").foregroundStyle(CurveTheme.muted)
                        }
                    }
                } else if let catalog {
                    let preps = catalog.preparation ?? []
                    let waiting = catalog.materials.filter { $0.playedAt == nil }
                    let replays = catalog.materials.filter { $0.playedAt != nil }.sorted { ($0.playedAt ?? "") < ($1.playedAt ?? "") }

                    if catalog.materials.isEmpty && preps.isEmpty {
                        CurvePanel {
                            Text("听力材料会随已学内容开放。")
                                .font(.system(size: 15))
                                .foregroundStyle(CurveTheme.muted)
                        }
                    }

                    if !preps.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("听前预习")
                                .font(.system(size: 19, weight: .semibold))
                                .foregroundStyle(CurveTheme.ink)
                            ForEach(preps) { card in
                                PreparationItemCard(card: card, busy: busy) { optionIndex in
                                    await answerPreparation(itemId: card.id, optionIndex: optionIndex)
                                }
                            }
                        }
                    }

                    if !waiting.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("待听")
                                .font(.system(size: 19, weight: .semibold))
                                .foregroundStyle(CurveTheme.ink)
                            ForEach(waiting) { material in
                                FixedListeningMaterialCard(material: material) { playedAt in
                                    markPlayed(id: material.id, playedAt: playedAt)
                                }
                            }
                        }
                    }

                    if !replays.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("回放")
                                .font(.system(size: 19, weight: .semibold))
                                .foregroundStyle(CurveTheme.ink)
                            ForEach(replays) { material in
                                FixedListeningMaterialCard(material: material) { playedAt in
                                    markPlayed(id: material.id, playedAt: playedAt)
                                }
                            }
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
        errorMessage = ""
        do {
            catalog = try await appState.api.get("/regular-listening/catalog")
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            errorMessage = error.localizedDescription
        }
    }

    private func answerPreparation(itemId: String, optionIndex: Int) async -> Bool {
        busy = true
        defer { busy = false }
        do {
            let res: FixedListeningPreparationResult = try await appState.api.post("/regular-listening/preparation", body: [
                "itemId": itemId,
                "optionIndex": optionIndex,
            ])
            if res.correct {
                catalog = res.state
            }
            return res.correct
        } catch {
            appState.handlePossibleAuthError(error)
            return false
        }
    }

    private func markPlayed(id: String, playedAt: String) {
        guard let current = catalog else { return }
        let updated = current.materials.map { item in
            item.id == id
                ? FixedListeningCatalog.Material(id: item.id, title: item.title, version: item.version, audio: item.audio, playedAt: playedAt, hasExercises: item.hasExercises)
                : item
        }
        catalog = FixedListeningCatalog(eligible: current.eligible, materials: updated, preparation: current.preparation)
    }
}

private struct PreparationItemCard: View {
    let card: FixedListeningCatalog.Preparation
    let busy: Bool
    let onAnswer: (Int) async -> Bool

    @State private var quizzing: Bool = false
    @State private var feedback: String = ""

    var body: some View {
        CurvePanel {
            if !quizzing {
                Text(card.form == card.reading ? card.form : "\(card.form)（\(card.reading)）")
                    .font(CurveTheme.japaneseFont(size: 20, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Text(card.meaning).font(.system(size: 15)).foregroundStyle(CurveTheme.ink)
                Text(card.usage).font(.system(size: 14)).foregroundStyle(CurveTheme.muted)
                Button("试着回答") {
                    quizzing = true
                }
                .buttonStyle(CurveSecondaryButtonStyle())
            } else {
                Text(card.prompt)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                ForEach(Array(card.options.enumerated()), id: \.offset) { idx, option in
                    Button(option) {
                        Task {
                            let ok = await onAnswer(idx)
                            if !ok {
                                feedback = "再想一想，也可以回看词义。"
                            }
                        }
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy)
                }
                if !feedback.isEmpty {
                    Text(feedback).font(.system(size: 14)).foregroundStyle(CurveTheme.incorrect)
                }
                Button("回看词义") {
                    feedback = ""
                    quizzing = false
                }
                .buttonStyle(CurveMinimalButtonStyle())
                .disabled(busy)
            }
        }
    }
}

private struct FixedListeningMaterialCard: View {
    @Environment(AppState.self) private var appState
    let material: FixedListeningCatalog.Material
    let onPlayed: (String) -> Void

    @State private var transcript: FixedListeningTranscript?
    @State private var busy: Bool = false
    @State private var ended: Bool = false
    @State private var errorMessage: String = ""

    var body: some View {
        CurvePanel {
            Text(material.title)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            if let playedAt = material.playedAt {
                Text("首次听完 \(CurveDateFormatter.formatShortDate(playedAt))")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }
            CurveAudioControls(url: material.audio, label: "播放录音") {
                Task { await savePlayback() }
            }
            if !errorMessage.isEmpty {
                Text(errorMessage).font(.system(size: 14)).foregroundStyle(CurveTheme.incorrect)
            }
            if ended && material.playedAt == nil && !errorMessage.isEmpty {
                Button("重试保存") {
                    Task { await savePlayback() }
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(busy)
            }
            if material.playedAt != nil && transcript == nil {
                Button(material.hasExercises == true ? "打开听后自查" : "显示文字") {
                    Task { await fetchTranscript() }
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(busy)
            }
            if let transcript {
                Divider().overlay(CurveTheme.line)
                if let exercises = transcript.exercises, !exercises.isEmpty {
                    Text("听后自查").font(.system(size: 16, weight: .semibold)).foregroundStyle(CurveTheme.ink)
                    ForEach(Array(exercises.enumerated()), id: \.offset) { idx, ex in
                        VStack(alignment: .leading, spacing: 4) {
                            Text("\(idx + 1). \(ex.prompt)").font(.system(size: 15)).foregroundStyle(CurveTheme.ink)
                            if let opts = ex.options {
                                ForEach(opts, id: \.self) { opt in
                                    Text("· \(opt)").font(.system(size: 14)).foregroundStyle(CurveTheme.muted)
                                }
                            }
                            DisclosureGroup("核对参考答案") {
                                Text(ex.accepted.joined(separator: "／"))
                                    .font(CurveTheme.japaneseFont(size: 14))
                                    .foregroundStyle(CurveTheme.accent)
                            }
                        }
                    }
                    DisclosureGroup("查看原文") {
                        transcriptBlock(transcript)
                    }
                    .tint(CurveTheme.accent)
                } else {
                    transcriptBlock(transcript)
                }
            }
        }
    }

    private func transcriptBlock(_ t: FixedListeningTranscript) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(t.text)
                .font(CurveTheme.japaneseFont(size: 18))
                .foregroundStyle(CurveTheme.ink)
                .lineSpacing(6)
            DisclosureGroup("查看假名和译文") {
                VStack(alignment: .leading, spacing: 6) {
                    Text(t.reading).font(CurveTheme.japaneseFont(size: 15)).foregroundStyle(CurveTheme.ink)
                    Text(t.zh).font(.system(size: 14)).foregroundStyle(CurveTheme.muted)
                }
                .padding(.top, 4)
            }
            .tint(CurveTheme.accent)
        }
    }

    private func savePlayback() async {
        ended = true
        guard !busy, material.playedAt == nil else { return }
        busy = true
        errorMessage = ""
        defer { busy = false }
        do {
            let res: FixedListeningReceiptResponse = try await appState.api.post("/regular-listening", body: [
                "materialId": material.id,
                "version": material.version,
            ])
            onPlayed(res.playedAt)
        } catch {
            errorMessage = "暂时无法保存播放记录。"
        }
    }

    private func fetchTranscript() async {
        busy = true
        errorMessage = ""
        defer { busy = false }
        let encodedId = material.id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? material.id
        let encodedVersion = material.version.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? material.version
        do {
            transcript = try await appState.api.get("/regular-listening?materialId=\(encodedId)&version=\(encodedVersion)")
        } catch {
            errorMessage = "暂时无法打开文字，请稍后再试。"
        }
    }
}
