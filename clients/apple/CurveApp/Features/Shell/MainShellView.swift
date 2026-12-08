import SwiftUI

struct RootView: View {
    @Environment(AppState.self) private var appState

    var body: some View {
        Group {
            if appState.showPublicKanaChart {
                KanaChartView(showBackButton: true) {
                    appState.showPublicKanaChart = false
                }
            } else {
                switch appState.authPhase {
                case .loading:
                    loadingView
                case .unauthenticated:
                    AccessView()
                case .needsProfile:
                    ProfileSetupView()
                case .ready:
                    MainShellView()
                }
            }
        }
        .background(CurveTheme.paper.ignoresSafeArea())
        .tint(CurveTheme.accent)
        .task {
            await appState.bootstrap()
        }
    }

    private var loadingView: some View {
        VStack(spacing: 16) {
            Text("Curve")
                .font(CurveTheme.brandFont)
                .foregroundStyle(CurveTheme.accent)
            if let error = appState.bootstrapError {
                Text(error)
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.incorrect)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)
                Button("重新连接") {
                    Task { await appState.bootstrap() }
                }
                .buttonStyle(CurveSecondaryButtonStyle(fullWidth: false))

                Button("前往登录或更改服务地址") {
                    appState.authPhase = .unauthenticated
                }
                .buttonStyle(CurveMinimalButtonStyle())
            } else {
                ProgressView()
                Text("正在打开学习页…")
                    .font(.system(size: 15))
                    .foregroundStyle(CurveTheme.muted)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(CurveTheme.paper.ignoresSafeArea())
    }
}

struct MainShellView: View {
    @Environment(AppState.self) private var appState
    #if os(iOS)
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    #endif

    private var useSidebarLayout: Bool {
        #if os(macOS)
        return true
        #else
        return horizontalSizeClass == .regular
        #endif
    }

    var body: some View {
        if let study = appState.activeStudy {
            activeStudyView(study)
        } else if useSidebarLayout {
            sidebarShell
        } else {
            compactTabShell
        }
    }

    private var sidebarShell: some View {
        @Bindable var state = appState
        return NavigationSplitView {
            List(selection: Binding<MainTab?>(
                get: { state.selectedTab },
                set: { if let tab = $0 { state.selectedTab = tab } }
            )) {
                Section {
                    ForEach(MainTab.allCases) { tab in
                        Label(tab.title, systemImage: tab.systemImage)
                            .tag(tab)
                    }
                } header: {
                    Text("Curve")
                        .font(CurveTheme.brandFont)
                        .foregroundStyle(CurveTheme.accent)
                        .textCase(nil)
                        .padding(.vertical, 6)
                }
            }
            .navigationSplitViewColumnWidth(min: 185, ideal: 210, max: 250)
            #if os(macOS)
            .listStyle(.sidebar)
            #endif
        } detail: {
            tabContent(for: state.selectedTab)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(CurveTheme.paper.ignoresSafeArea())
        }
    }

    private var compactTabShell: some View {
        @Bindable var state = appState
        return VStack(spacing: 0) {
            // Subtle top brand bar with Settings shortcut (matches Web header)
            HStack {
                Text("Curve")
                    .font(CurveTheme.brandFont)
                    .foregroundStyle(CurveTheme.accent)
                Spacer()
                Button {
                    state.selectedTab = .settings
                } label: {
                    Image(systemName: state.selectedTab == .settings ? "gearshape.fill" : "gearshape")
                        .font(.system(size: 18))
                        .foregroundStyle(state.selectedTab == .settings ? CurveTheme.accent : CurveTheme.ink)
                        .frame(width: 40, height: 40)
                }
                .accessibilityLabel("设置")
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 6)
            .background(CurveTheme.paper)

            Divider().overlay(CurveTheme.line)

            TabView(selection: $state.selectedTab) {
                TodayView()
                    .tabItem { Label("今日", systemImage: "book") }
                    .tag(MainTab.today)
                ProgressOverviewView()
                    .tabItem { Label("进度", systemImage: "chart.bar") }
                    .tag(MainTab.progress)
                MediaCatalogView()
                    .tabItem { Label("影视推荐", systemImage: "film") }
                    .tag(MainTab.media)
                SettingsView()
                    .tabItem { Label("设置", systemImage: "gearshape") }
                    .tag(MainTab.settings)
            }
        }
    }

    @ViewBuilder
    private func tabContent(for tab: MainTab) -> some View {
        switch tab {
        case .today:
            TodayView()
        case .progress:
            ProgressOverviewView()
        case .media:
            MediaCatalogView()
        case .kana:
            KanaChartView()
        case .settings:
            SettingsView()
        }
    }

    @ViewBuilder
    private func activeStudyView(_ destination: StudyDestination) -> some View {
        switch destination {
        case .hiraganaLesson(let initial):
            KanaStudyView(initialState: initial, katakana: false) {
                appState.exitStudy()
            }
        case .katakanaHome:
            KatakanaHomeView {
                appState.exitStudy()
            }
        case .katakanaLesson(let initial):
            KanaStudyView(initialState: initial, katakana: true) {
                appState.openStudy(.katakanaHome)
            }
        case .starterLesson:
            StarterLessonView {
                appState.exitStudy()
            }
        case .starterReview(let focus):
            StarterReviewView(focus: focus) {
                appState.exitStudy()
            }
        case .starterConcepts(let highlightId):
            StarterConceptsView(highlightId: highlightId) {
                appState.exitStudy()
            }
        case .n5Study(let readingEnabled):
            N5StudyView(readingEnabled: readingEnabled) {
                appState.exitStudy()
            }
        case .courseStudy(let level):
            CourseStudyView(level: level) {
                appState.exitStudy()
            }
        case .regularReading:
            RegularReadingView {
                appState.exitStudy()
            }
        case .fixedListening:
            FixedListeningView {
                appState.exitStudy()
            }
        case .kanaChartStandalone:
            KanaChartView(showBackButton: true) {
                appState.exitStudy()
            }
        case .about:
            AboutView {
                appState.exitStudy()
            }
        }
    }
}
