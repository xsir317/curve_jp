import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

struct KanaChartView: View {
    @Environment(AppState.self) private var appState
    var showBackButton: Bool = false
    var onBack: (() -> Void)? = nil

    @State private var chart: KanaChart?
    @State private var errorMessage: String = ""
    @State private var loading: Bool = false
    @State private var exportNotice: String = ""

    private let vowels = ["a", "i", "u", "e", "o"]

    var body: some View {
        VStack(spacing: 0) {
            if showBackButton, let onBack {
                StudyTopBar(exitTitle: "返回学习", title: "日语五十音图", onExit: onBack)
            }

            CurvePageContainer(maxWidth: 960) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("日语五十音图")
                            .font(.system(size: 28, weight: .bold))
                            .foregroundStyle(CurveTheme.ink)
                        Text("左为平假名，右为片假名，各自下方标注字源。点击假名播放单音。")
                            .font(.system(size: 14))
                            .foregroundStyle(CurveTheme.muted)
                    }
                    Spacer(minLength: 12)
                    if let chart {
                        Button {
                            exportA4PDF(chart: chart)
                        } label: {
                            Label("导出 A4", systemImage: "printer")
                        }
                        .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false))
                    }
                }

                if !exportNotice.isEmpty {
                    Text(exportNotice)
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.correct)
                }

                if loading && chart == nil {
                    CurvePanel {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("正在加载五十音图…").foregroundStyle(CurveTheme.muted)
                        }
                    }
                } else if !errorMessage.isEmpty {
                    CurveErrorBanner(message: errorMessage, reloadLabel: "重新加载") {
                        Task { await load() }
                    }
                } else if let chart {
                    ViewThatFits(in: .horizontal) {
                        // Wide layout (iPad landscape / macOS): 2 columns side by side
                        HStack(alignment: .top, spacing: 20) {
                            sectionBlock(title: "清音", rows: chart.basic)
                                .frame(minWidth: 420, maxWidth: .infinity)
                            VStack(alignment: .leading, spacing: 16) {
                                sectionBlock(title: "浊音和半浊音", rows: chart.marked)
                                Text("从对应清音加浊点或半浊点，字源栏列出基础字形的来源。")
                                    .font(.system(size: 12))
                                    .foregroundStyle(CurveTheme.muted)
                                Text("标准日语里，「じ／ぢ」同音，「ず／づ」同音。词语按实际拼写输入。")
                                    .font(.system(size: 12))
                                    .foregroundStyle(CurveTheme.muted)
                                nasalSection(chart.nasal)
                                notesBlock()
                            }
                            .frame(minWidth: 380, maxWidth: .infinity)
                        }

                        // Compact layout (iPhone / narrow window): stacked
                        VStack(alignment: .leading, spacing: 20) {
                            sectionBlock(title: "清音", rows: chart.basic)
                            sectionBlock(title: "浊音和半浊音", rows: chart.marked)
                            Text("从对应清音加浊点或半浊点，字源栏列出基础字形的来源。")
                                .font(.system(size: 12))
                                .foregroundStyle(CurveTheme.muted)
                            Text("标准日语里，「じ／ぢ」同音，「ず／づ」同音。词语按实际拼写输入。")
                                .font(.system(size: 12))
                                .foregroundStyle(CurveTheme.muted)
                            nasalSection(chart.nasal)
                            notesBlock()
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

    private func sectionBlock(title: String, rows: [KanaChartRow]) -> some View {
        CurvePanel {
            Text(title)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)

            VStack(spacing: 6) {
                // Header row
                HStack(spacing: 4) {
                    Text("行")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(CurveTheme.muted)
                        .frame(width: 28)
                    ForEach(vowels, id: \.self) { v in
                        Text(v)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(CurveTheme.muted)
                            .frame(maxWidth: .infinity)
                    }
                }

                ForEach(rows) { row in
                    HStack(spacing: 4) {
                        Text(row.heading.replacingOccurrences(of: "行", with: ""))
                            .font(CurveTheme.japaneseFont(size: 13, weight: .medium))
                            .foregroundStyle(CurveTheme.muted)
                            .frame(width: 28)

                        ForEach(0..<5, id: \.self) { idx in
                            if idx < row.cells.count, let entry = row.cells[idx] {
                                kanaCell(entry)
                            } else {
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(CurveTheme.paper.opacity(0.45))
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 68)
                            }
                        }
                    }
                }
            }
        }
    }

    private func nasalSection(_ nasal: KanaChartEntry) -> some View {
        CurvePanel {
            Text("拨音")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(CurveTheme.ink)
            kanaCell(nasal)
                .frame(maxWidth: 120)
        }
    }

    private func kanaCell(_ entry: KanaChartEntry) -> some View {
        let playing = appState.audio.activeKey == "kana:\(entry.hiragana)" && (appState.audio.isPlaying || appState.audio.isLoading)
        return Button {
            appState.audio.play(url: entry.audio, rate: 1.0, key: "kana:\(entry.hiragana)")
        } label: {
            VStack(spacing: 2) {
                HStack(spacing: 4) {
                    VStack(spacing: 0) {
                        Text(entry.hiragana)
                            .font(CurveTheme.textbookKanaFont(size: 20))
                            .foregroundStyle(CurveTheme.ink)
                        Text(KanaChartEntry.shortOrigin(entry.hiraganaOrigin))
                            .font(.system(size: 10))
                            .foregroundStyle(CurveTheme.muted)
                            .lineLimit(1)
                    }
                    VStack(spacing: 0) {
                        Text(entry.katakana)
                            .font(CurveTheme.textbookKanaFont(size: 20))
                            .foregroundStyle(CurveTheme.ink)
                        Text(KanaChartEntry.shortOrigin(entry.katakanaOrigin))
                            .font(.system(size: 10))
                            .foregroundStyle(CurveTheme.muted)
                            .lineLimit(1)
                    }
                }
                Text(entry.inputKey != nil ? "读音 \(entry.reading)" : entry.reading)
                    .font(.system(size: 10.5, weight: .medium))
                    .foregroundStyle(CurveTheme.accent)
                    .lineLimit(1)
                if let inputKey = entry.inputKey {
                    Text("键入 \(inputKey)")
                        .font(.system(size: 9.5))
                        .foregroundStyle(CurveTheme.muted)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 74)
            .background(
                RoundedRectangle(cornerRadius: 8)
                    .fill(playing ? CurveTheme.accentTint : CurveTheme.paper)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 8)
                    .stroke(playing ? CurveTheme.accent : CurveTheme.line, lineWidth: playing ? 1.5 : 1)
            )
        }
        .buttonStyle(.plain)
        .accessibilityLabel("播放 \(entry.hiragana) \(entry.katakana)，\(entry.inputKey.map { "读音 \(entry.reading)，键入 \($0)" } ?? entry.reading)")
    }

    private func notesBlock() -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("* 字源有异说。「ン」一说来自古代鼻音记号。")
            Text("「は」作话题助词时读 wa，「へ」作方向助词时读 e。")
        }
        .font(.system(size: 12))
        .foregroundStyle(CurveTheme.muted)
    }

    private func load() async {
        loading = true
        errorMessage = ""
        defer { loading = false }
        do {
            chart = try await appState.api.get("/kana")
        } catch is CancellationError {
            return
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func exportA4PDF(chart: KanaChart) {
        // A4 landscape in points (297mm x 210mm -> 842 x 595 pt)
        let pageSize = CGSize(width: 842, height: 595)
        let pdfView = PrintableKanaChartView(chart: chart)
            .frame(width: pageSize.width, height: pageSize.height)
            .background(Color.white)
            .environment(\.colorScheme, .light)

        let renderer = ImageRenderer(content: pdfView)
        renderer.proposedSize = ProposedViewSize(pageSize)

        let tempURL = FileManager.default.temporaryDirectory.appendingPathComponent("curve-kana-chart-a4.pdf")
        renderer.render { size, context in
            var box = CGRect(origin: .zero, size: size)
            guard let pdf = CGContext(tempURL as CFURL, mediaBox: &box, nil) else { return }
            pdf.beginPDFPage(nil)
            context(pdf)
            pdf.endPDFPage()
            pdf.closePDF()
        }

        #if canImport(AppKit)
        NSWorkspace.shared.open(tempURL)
        exportNotice = "已生成 A4 横向 PDF 并打开预览。"
        #elseif canImport(UIKit)
        let printInfo = UIPrintInfo(dictionary: nil)
        printInfo.outputType = .general
        printInfo.orientation = .landscape
        printInfo.jobName = "日语五十音图"
        let controller = UIPrintInteractionController.shared
        controller.printInfo = printInfo
        controller.printingItem = tempURL
        controller.present(animated: true)
        exportNotice = "已准备 A4 横向打印。"
        #endif
    }
}

private struct PrintableKanaChartView: View {
    let chart: KanaChart
    private let vowels = ["a", "i", "u", "e", "o"]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("日语五十音图")
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(Color.black)
                Spacer()
                Text("左平假名 · 右片假名 · 下方字源")
                    .font(.system(size: 10))
                    .foregroundStyle(Color.gray)
            }

            HStack(alignment: .top, spacing: 18) {
                printTable(title: "清音", rows: chart.basic)
                    .frame(maxWidth: .infinity)

                VStack(alignment: .leading, spacing: 10) {
                    printTable(title: "浊音和半浊音", rows: chart.marked)
                    HStack(spacing: 12) {
                        Text("拨音")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(Color.black)
                        printCell(chart.nasal)
                            .frame(width: 72)
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        Text("* 字源有异说。「ン」一说来自古代鼻音记号。")
                        Text("「は」作话题助词时读 wa，「へ」作方向助词时读 e。")
                    }
                    .font(.system(size: 9))
                    .foregroundStyle(Color.gray)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .padding(26) // ~9mm margin
    }

    private func printTable(title: String, rows: [KanaChartRow]) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Color.black)
            HStack(spacing: 3) {
                Text("行").font(.system(size: 9)).frame(width: 18)
                ForEach(vowels, id: \.self) { v in
                    Text(v).font(.system(size: 9, weight: .semibold)).frame(maxWidth: .infinity)
                }
            }
            .foregroundStyle(Color.gray)

            ForEach(rows) { row in
                HStack(spacing: 3) {
                    Text(row.heading.replacingOccurrences(of: "行", with: ""))
                        .font(.system(size: 10))
                        .foregroundStyle(Color.gray)
                        .frame(width: 18)
                    ForEach(0..<5, id: \.self) { idx in
                        if idx < row.cells.count, let cell = row.cells[idx] {
                            printCell(cell)
                        } else {
                            Color.clear.frame(maxWidth: .infinity, minHeight: 38, maxHeight: 38)
                        }
                    }
                }
            }
        }
    }

    private func printCell(_ entry: KanaChartEntry) -> some View {
        VStack(spacing: 1) {
            HStack(spacing: 3) {
                VStack(spacing: 0) {
                    Text(entry.hiragana).font(CurveTheme.textbookKanaFont(size: 13))
                    Text(KanaChartEntry.shortOrigin(entry.hiraganaOrigin)).font(.system(size: 7)).foregroundStyle(Color.gray)
                }
                VStack(spacing: 0) {
                    Text(entry.katakana).font(CurveTheme.textbookKanaFont(size: 13))
                    Text(KanaChartEntry.shortOrigin(entry.katakanaOrigin)).font(.system(size: 7)).foregroundStyle(Color.gray)
                }
            }
            Text(entry.reading).font(.system(size: 8, weight: .medium)).foregroundStyle(Color.black)
        }
        .foregroundStyle(Color.black)
        .frame(maxWidth: .infinity, minHeight: 38, maxHeight: 38)
        .overlay(RoundedRectangle(cornerRadius: 4).stroke(Color.black.opacity(0.35), lineWidth: 0.6))
    }
}
