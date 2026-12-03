import SwiftUI

struct StarterConceptsView: View {
    @Environment(AppState.self) private var appState
    let highlightId: String?
    let onExit: () -> Void

    @State private var state: StarterConceptState?
    @State private var busy: Bool = false
    @State private var loadError: String = ""
    @State private var messages: [String: (kind: String, text: String)] = [:]

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(exitTitle: "返回", title: "起步手册", onExit: onExit)

            ScrollViewReader { proxy in
                CurvePageContainer {
                    if !loadError.isEmpty {
                        CurveErrorBanner(message: loadError, reloadLabel: "重新加载") {
                            Task { await load() }
                        }
                    } else if state == nil {
                        CurvePanel {
                            HStack(spacing: 10) {
                                ProgressView()
                                Text("正在加载起步手册…").foregroundStyle(CurveTheme.muted)
                            }
                        }
                    } else if let state {
                        if state.concepts.isEmpty && (state.explanations?.isEmpty ?? true) && (state.readings?.isEmpty ?? true) {
                            CurvePanel {
                                Text("接触课内例句后，相关讲解会出现在这里。")
                                    .font(.system(size: 15))
                                    .foregroundStyle(CurveTheme.muted)
                            }
                        }

                        ForEach(state.concepts) { concept in
                            conceptCard(concept)
                                .id(concept.id)
                        }

                        if let explanations = state.explanations, !explanations.isEmpty {
                            CurvePanel {
                                Text("词汇与句型")
                                    .font(.system(size: 18, weight: .semibold))
                                    .foregroundStyle(CurveTheme.ink)
                                ForEach(explanations) { item in
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(item.label)
                                            .font(CurveTheme.japaneseFont(size: 17, weight: .medium))
                                            .foregroundStyle(CurveTheme.ink)
                                        Text(item.meaning)
                                            .font(.system(size: 14))
                                            .foregroundStyle(CurveTheme.muted)
                                    }
                                    .padding(.vertical, 3)
                                }
                            }
                        }

                        if let readings = state.readings, !readings.isEmpty {
                            CurvePanel {
                                Text("补充阅读")
                                    .font(.system(size: 18, weight: .semibold))
                                    .foregroundStyle(CurveTheme.ink)
                                ForEach(readings) { reading in
                                    SupplementaryReadingCard(reading: reading)
                                }
                            }
                        }
                    }
                }
                .onChange(of: state != nil) { _, loaded in
                    if loaded, let target = highlightId {
                        withAnimation {
                            proxy.scrollTo(target, anchor: .top)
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

    private func conceptCard(_ concept: StarterConceptState.Concept) -> some View {
        CurvePanel {
            Text(concept.title)
                .font(.system(size: 19, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)

            ForEach(Array(concept.examples.enumerated()), id: \.offset) { idx, ex in
                VStack(alignment: .leading, spacing: 6) {
                    Text(ex.reading)
                        .font(CurveTheme.japaneseFont(size: 19))
                        .foregroundStyle(CurveTheme.ink)
                    Text(ex.zh)
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                    if !ex.audio.isEmpty {
                        CurveAudioControls(url: ex.audio, label: "播放第 \(idx + 1) 句")
                    }
                }
                .padding(.vertical, 4)
            }

            Text(concept.body)
                .font(.system(size: 15))
                .foregroundStyle(CurveTheme.ink)
                .lineSpacing(5)

            if let check = concept.check {
                Divider().overlay(CurveTheme.line)
                Text(check.prompt)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(CurveTheme.ink)
                ForEach(Array(check.options.enumerated()), id: \.offset) { idx, opt in
                    Button(opt) {
                        submit(id: concept.id, body: [
                            "action": "answer",
                            "id": concept.id,
                            "checkId": check.id,
                            "option": idx,
                        ])
                    }
                    .buttonStyle(CurveSecondaryButtonStyle())
                    .disabled(busy)
                }
            } else if concept.state == "unread" {
                Button("读完了") {
                    submit(id: concept.id, body: ["action": "complete", "id": concept.id])
                }
                .buttonStyle(CurveSecondaryButtonStyle())
                .disabled(busy)
            }

            if concept.state == "read" && concept.suggested == "revisit" {
                Button("记为已回看") {
                    submit(id: concept.id, body: ["action": "revisit", "id": concept.id])
                }
                .buttonStyle(CurveSecondaryButtonStyle(tinted: true))
                .disabled(busy)
            }

            if let msg = messages[concept.id] {
                Text(msg.text)
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(msg.kind == "success" ? CurveTheme.correct : CurveTheme.incorrect)
            } else if concept.state == "read" {
                Text("已读")
                    .font(.system(size: 13))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
    }

    private func load() async {
        loadError = ""
        do {
            state = try await appState.api.get("/starter-concepts")
        } catch is CancellationError {
            return
        } catch {
            appState.handlePossibleAuthError(error)
            loadError = error.localizedDescription
        }
    }

    private func submit(id: String, body: [String: Any]) {
        guard !busy else { return }
        busy = true
        messages.removeValue(forKey: id)
        Task {
            defer { busy = false }
            do {
                let result: StarterConceptResult = try await appState.api.post("/starter-concepts", body: body)
                state = result.state
                let card = result.state.concepts.first(where: { $0.id == id })
                if result.correct == false {
                    messages[id] = ("incorrect", "这次没有答对。再看一遍例句，然后试一次。")
                } else if body["action"] as? String == "revisit" {
                    messages[id] = ("success", "已记录回看。")
                } else if card?.state == "read" {
                    messages[id] = ("success", "讲解已读。")
                } else {
                    messages[id] = ("success", "答对了。请继续下一题。")
                }
            } catch {
                appState.handlePossibleAuthError(error)
                messages[id] = ("error", error.localizedDescription)
            }
        }
    }
}

private struct SupplementaryReadingCard: View {
    let reading: StarterConceptState.Reading
    @State private var showTranslation: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(reading.title)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            ForEach(reading.lines) { line in
                VStack(alignment: .leading, spacing: 2) {
                    Text(line.speaker).font(.system(size: 12)).foregroundStyle(CurveTheme.muted)
                    Text(line.text).font(CurveTheme.japaneseFont(size: 18)).foregroundStyle(CurveTheme.ink)
                }
            }
            DisclosureGroup("查看假名和译文", isExpanded: $showTranslation) {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(reading.lines) { line in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(line.speaker).font(.system(size: 12)).foregroundStyle(CurveTheme.muted)
                            Text(line.reading).font(CurveTheme.japaneseFont(size: 15)).foregroundStyle(CurveTheme.ink)
                            Text(line.zh).font(.system(size: 14)).foregroundStyle(CurveTheme.muted)
                        }
                    }
                }
                .padding(.top, 6)
            }
            .tint(CurveTheme.accent)
        }
        .padding(.vertical, 6)
    }
}
