import SwiftUI

struct MediaCatalogView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.openURL) private var openURL

    @State private var works: [MediaRecommendation] = []
    @State private var selectedCategory: String = "all"
    @State private var selectedTags: Set<String> = []
    @State private var selectedDifficulty: String = "all"
    @State private var showFilters: Bool = false

    private let categories: [(id: String, label: String)] = [
        ("all", "全部"),
        ("drama", "日剧"),
        ("film", "电影"),
        ("anime", "动漫"),
        ("other", "其他"),
    ]

    private let allTags: [String] = [
        "日常", "体育", "职场", "美食", "奇幻", "科幻", "青春",
        "悬疑", "科普", "历史", "音乐", "医疗", "律政", "爱情",
    ]

    private let difficulties: [(id: String, label: String)] = [
        ("all", "不限"),
        ("easy", "较易"),
        ("medium", "中等"),
        ("hard", "较难"),
    ]

    private var filteredWorks: [MediaRecommendation] {
        works.filter {
            $0.matches(category: selectedCategory, tags: selectedTags, difficulty: selectedDifficulty)
        }
    }

    private var hasFilters: Bool {
        selectedCategory != "all" || !selectedTags.isEmpty || selectedDifficulty != "all"
    }

    var body: some View {
        CurvePageContainer {
            VStack(alignment: .leading, spacing: 6) {
                Text("日语影视推荐")
                    .font(.system(size: 32, weight: .bold))
                    .foregroundStyle(CurveTheme.ink)
                Text("按类型、题材和日语听力难度挑选日剧、电影、动漫和其他日语视频。")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }
            .padding(.bottom, 4)

            CurvePanel {
                VStack(alignment: .leading, spacing: 12) {
                    Text("类型")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(CurveTheme.ink)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(categories, id: \.id) { cat in
                                let active = selectedCategory == cat.id
                                Button(cat.label) {
                                    selectedCategory = cat.id
                                }
                                .font(.system(size: 14, weight: active ? .semibold : .regular))
                                .foregroundStyle(active ? CurveTheme.accent : CurveTheme.ink)
                                .padding(.horizontal, 14)
                                .frame(minHeight: 36)
                                .background(Capsule().fill(active ? CurveTheme.accentTint : CurveTheme.paper))
                                .overlay(Capsule().stroke(active ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    DisclosureGroup(isExpanded: $showFilters) {
                        VStack(alignment: .leading, spacing: 12) {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("题材（可多选，需同时符合）")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(CurveTheme.muted)
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 68), spacing: 8)], spacing: 8) {
                                    ForEach(allTags, id: \.self) { tag in
                                        let active = selectedTags.contains(tag)
                                        Button(tag) {
                                            if active { selectedTags.remove(tag) } else { selectedTags.insert(tag) }
                                        }
                                        .font(.system(size: 13))
                                        .foregroundStyle(active ? CurveTheme.accent : CurveTheme.ink)
                                        .frame(maxWidth: .infinity, minHeight: 34)
                                        .background(Capsule().fill(active ? CurveTheme.accentTint : CurveTheme.paper))
                                        .overlay(Capsule().stroke(active ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                                        .buttonStyle(.plain)
                                    }
                                }
                            }

                            VStack(alignment: .leading, spacing: 6) {
                                Text("听力难度")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(CurveTheme.muted)
                                HStack(spacing: 8) {
                                    ForEach(difficulties, id: \.id) { diff in
                                        let active = selectedDifficulty == diff.id
                                        Button(diff.label) {
                                            selectedDifficulty = diff.id
                                        }
                                        .font(.system(size: 13, weight: active ? .semibold : .regular))
                                        .foregroundStyle(active ? CurveTheme.accent : CurveTheme.ink)
                                        .frame(maxWidth: .infinity, minHeight: 36)
                                        .background(RoundedRectangle(cornerRadius: 8).fill(active ? CurveTheme.accentTint : CurveTheme.paper))
                                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(active ? CurveTheme.accent : CurveTheme.line, lineWidth: 1))
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                        .padding(.top, 8)
                    } label: {
                        HStack {
                            Text("题材与听力难度筛选")
                                .font(.system(size: 14, weight: .medium))
                                .foregroundStyle(CurveTheme.accent)
                            if !selectedTags.isEmpty || selectedDifficulty != "all" {
                                Text("已选")
                                    .font(.system(size: 12))
                                    .foregroundStyle(CurveTheme.accent)
                            }
                        }
                    }
                    .tint(CurveTheme.accent)

                    if hasFilters {
                        Button("清除筛选") {
                            selectedCategory = "all"
                            selectedTags = []
                            selectedDifficulty = "all"
                        }
                        .buttonStyle(CurveMinimalButtonStyle())
                    }
                }
            }

            HStack {
                Text("作品清单")
                    .font(.system(size: 19, weight: .semibold))
                    .foregroundStyle(CurveTheme.ink)
                Spacer()
                Text("\(filteredWorks.count) 部作品")
                    .font(.system(size: 14))
                    .foregroundStyle(CurveTheme.muted)
            }

            if filteredWorks.isEmpty {
                CurvePanel {
                    Text(works.isEmpty ? "作品清单整理中。" : "没有符合这些条件的作品。")
                        .font(.system(size: 15))
                        .foregroundStyle(CurveTheme.muted)
                }
            } else {
                ForEach(filteredWorks) { work in
                    MediaWorkCard(work: work) { url in
                        openURL(url)
                    }
                }
            }

            if let webURL = try? appState.api.resolveURL("/media") {
                Button("在浏览器中查看网页版影视推荐") {
                    openURL(webURL)
                }
                .buttonStyle(CurveMinimalButtonStyle())
            }
        }
        .onAppear {
            if works.isEmpty {
                works = MediaRecommendationsLoader.loadBundled()
            }
        }
    }
}

private struct MediaWorkCard: View {
    let work: MediaRecommendation
    let onOpenURL: (URL) -> Void

    var body: some View {
        CurvePanel {
            HStack(spacing: 8) {
                Text(work.categoryLabel)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(CurveTheme.accent)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Capsule().fill(CurveTheme.accentTint))
                if let diff = work.listeningDifficultyLabel {
                    Text("听力\(diff)")
                        .font(.system(size: 12))
                        .foregroundStyle(CurveTheme.muted)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Capsule().fill(CurveTheme.paper))
                }
                Spacer()
                if let douban = work.douban, let url = URL(string: douban.url) {
                    Button("豆瓣 \(String(format: "%.1f", douban.score))") {
                        onOpenURL(url)
                    }
                    .buttonStyle(.plain)
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(CurveTheme.accent)
                    .underline()
                }
            }

            Text(work.titleZh)
                .font(.system(size: 19, weight: .bold))
                .foregroundStyle(CurveTheme.ink)
            if work.titleJa != work.titleZh {
                Text(work.titleJa)
                    .font(CurveTheme.japaneseFont(size: 15))
                    .foregroundStyle(CurveTheme.muted)
            }

            if !work.tags.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(work.tags, id: \.self) { tag in
                            Text(tag)
                                .font(.system(size: 12))
                                .foregroundStyle(CurveTheme.muted)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(RoundedRectangle(cornerRadius: 6).fill(CurveTheme.paper))
                        }
                    }
                }
            }

            if work.viewingStatus == "unwatched" {
                Text("未完整观看 · 参考公开评价")
                    .font(.system(size: 12))
                    .foregroundStyle(CurveTheme.muted)
            }

            Text(work.description)
                .font(.system(size: 15))
                .foregroundStyle(CurveTheme.ink)
                .lineSpacing(4)

            if let links = work.watchLinks, !links.isEmpty {
                HStack(spacing: 10) {
                    Text("正版观看")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                    ForEach(links) { link in
                        if let url = URL(string: link.url) {
                            Button(link.label) { onOpenURL(url) }
                                .buttonStyle(.plain)
                                .font(.system(size: 13))
                                .foregroundStyle(CurveTheme.accent)
                                .underline()
                        }
                    }
                }
            }

            if let sources = work.sources, !sources.isEmpty {
                HStack(spacing: 10) {
                    Text("参考来源")
                        .font(.system(size: 13))
                        .foregroundStyle(CurveTheme.muted)
                    ForEach(sources) { link in
                        if let url = URL(string: link.url) {
                            Button(link.label) { onOpenURL(url) }
                                .buttonStyle(.plain)
                                .font(.system(size: 13))
                                .foregroundStyle(CurveTheme.accent)
                                .underline()
                        }
                    }
                }
            }
        }
    }
}
