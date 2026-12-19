import SwiftUI

@main
struct CurveApp: App {
    @State private var appState = AppState()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(appState)
                .preferredColorScheme(appState.themePreference.colorScheme)
                #if os(macOS)
                .frame(minWidth: 760, minHeight: 580)
                #endif
        }
        #if os(macOS)
        .defaultSize(width: 980, height: 720)
        .commands {
            CommandMenu("学习") {
                Button("今日") { appState.selectedTab = .today }
                    .keyboardShortcut("1", modifiers: .command)
                Button("进度") { appState.selectedTab = .progress }
                    .keyboardShortcut("2", modifiers: .command)
                Button("五十音图") { appState.selectedTab = .kana }
                    .keyboardShortcut("3", modifiers: .command)
                Button("刷新当前页") { appState.refreshToken += 1 }
                    .keyboardShortcut("r", modifiers: .command)
            }
        }
        #endif
    }
}
