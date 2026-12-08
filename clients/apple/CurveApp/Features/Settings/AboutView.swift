import SwiftUI

struct AboutView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.openURL) private var openURL
    let onExit: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            StudyTopBar(exitTitle: "返回", title: "关于 Curve", onExit: onExit)

            CurvePageContainer {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Curve")
                        .font(CurveTheme.brandFont)
                        .foregroundStyle(CurveTheme.accent)
                    Text("关于 Curve")
                        .font(.system(size: 30, weight: .bold))
                        .foregroundStyle(CurveTheme.ink)
                    Text("面向中文母语者的日语学习应用，覆盖从零基础到 N1 的系统课程与跨级复习。")
                        .font(.system(size: 15))
                        .foregroundStyle(CurveTheme.muted)
                }

                CurvePanel {
                    Text("产品介绍（演示文稿 PDF）")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    Text("查看 Curve 设计理念、N5 至 N1 课程体系与核心功能介绍。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.muted)
                    if let pdfURL = try? appState.api.resolveURL("/curve-intro.pdf") {
                        Button("打开 Curve 产品介绍 PDF") {
                            openURL(pdfURL)
                        }
                        .buttonStyle(CurvePrimaryButtonStyle())
                    }
                }

                CurvePanel {
                    Text("课程来源与许可")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)

                    Text("N5 到 N1 的词形、读音、句型和分级参考 OpenJLPT 0.3.0。感谢 OpenJLPT 贡献者，以及提供词汇和汉字分级参考的 Jonathan Waller。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.ink)
                        .lineSpacing(4)

                    Text("OpenJLPT 用 James William Breen 和 EDRDG 的 JMdict、KANJIDIC2 核对词形和读音，并使用 Tatoeba 提供的上游词汇例句。N5 部分词中读音的切分参考 Doublevil 与贡献者的 JmdictFurigana。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.ink)
                        .lineSpacing(4)

                    Text("Curve 核对读音、拆分用法，并按教学目标调整课次和优先级。课内中文讲解、例句、短文和练习由 Curve 编写。派生索引沿用 CC BY-SA 4.0。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.ink)
                        .lineSpacing(4)

                    Text("课程安排参考社区分级和官方样题。各级能力要求与题型可查阅国际交流基金的 JLPT 说明。")
                        .font(.system(size: 14))
                        .foregroundStyle(CurveTheme.ink)
                        .lineSpacing(4)

                    HStack(spacing: 16) {
                        if let aboutURL = try? appState.api.resolveURL("/about") {
                            Button("查看网页版说明") {
                                openURL(aboutURL)
                            }
                            .buttonStyle(CurveMinimalButtonStyle())
                        }
                        if let jlptURL = URL(string: "https://www.jpf.go.jp/j/project/japanese/test/") {
                            Button("JLPT 官方说明") {
                                openURL(jlptURL)
                            }
                            .buttonStyle(CurveMinimalButtonStyle())
                        }
                    }
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
    }
}
