import Foundation
import Observation
import SwiftUI

extension ThemePreference {
    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

enum MainTab: String, CaseIterable, Identifiable, Hashable {
    case today
    case progress
    case media
    case kana
    case settings

    var id: String { rawValue }

    var title: String {
        switch self {
        case .today: return "今日"
        case .progress: return "进度"
        case .media: return "影视推荐"
        case .kana: return "五十音图"
        case .settings: return "设置"
        }
    }

    var systemImage: String {
        switch self {
        case .today: return "book"
        case .progress: return "chart.bar"
        case .media: return "film"
        case .kana: return "character.ja"
        case .settings: return "gearshape"
        }
    }
}

enum StudyDestination: Hashable, Identifiable {
    case hiraganaLesson(KanaStudyState)
    case katakanaHome
    case katakanaLesson(KanaStudyState)
    case starterLesson
    case starterReview(focus: String?)
    case starterConcepts(highlightId: String?)
    case n5Study(readingEnabled: Bool)
    case courseStudy(CourseLevel)
    case regularReading
    case fixedListening
    case kanaChartStandalone
    case about

    var id: String {
        switch self {
        case .hiraganaLesson: return "hiragana"
        case .katakanaHome: return "katakana-home"
        case .katakanaLesson: return "katakana"
        case .starterLesson: return "starter"
        case .starterReview(let focus): return "starter-review-\(focus ?? "all")"
        case .starterConcepts(let hid): return "starter-concepts-\(hid ?? "all")"
        case .n5Study: return "n5-study"
        case .courseStudy(let level): return "course-\(level.rawValue)"
        case .regularReading: return "regular-reading"
        case .fixedListening: return "fixed-listening"
        case .kanaChartStandalone: return "kana-standalone"
        case .about: return "about"
        }
    }

    static func == (lhs: StudyDestination, rhs: StudyDestination) -> Bool {
        lhs.id == rhs.id
    }

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }
}

@Observable
@MainActor
final class AppState {
    enum AuthPhase: Equatable {
        case loading
        case unauthenticated
        case needsProfile
        case ready
    }

    let api: CurveAPIClient
    let audio: AudioPlayerService

    var serverURL: String
    var serverEnvironment: ServerEnvironment
    var themePreference: ThemePreference
    var account: Account?
    var authPhase: AuthPhase = .loading
    var bootstrapError: String?
    var busy: Bool = false

    var selectedTab: MainTab = .today
    var activeStudy: StudyDestination?
    var showPublicKanaChart: Bool = false
    var refreshToken: Int = 0

    private static let themeKey = "curve-theme"

    init() {
        let client = CurveAPIClient()
        self.api = client
        self.audio = AudioPlayerService(apiClient: client)
        self.serverURL = client.baseURLString
        self.serverEnvironment = client.currentEnvironment
        let savedTheme = UserDefaults.standard.string(forKey: Self.themeKey)
        self.themePreference = savedTheme.flatMap(ThemePreference.init(rawValue:)) ?? .system
    }

    func updateThemePreference(_ next: ThemePreference) {
        themePreference = next
        if next == .system {
            UserDefaults.standard.removeObject(forKey: Self.themeKey)
        } else {
            UserDefaults.standard.set(next.rawValue, forKey: Self.themeKey)
        }
    }

    func bootstrap() async {
        authPhase = .loading
        bootstrapError = nil
        do {
            let response: SessionResponse = try await api.get("/session")
            applyAccount(response.account)
        } catch {
            bootstrapError = error.localizedDescription
        }
    }

    func updateServerURL(_ raw: String) async {
        audio.stop()
        serverURL = api.updateBaseURL(raw)
        serverEnvironment = api.currentEnvironment
        account = nil
        activeStudy = nil
        await bootstrap()
    }

    func selectServerEnvironment(_ env: ServerEnvironment) async {
        if let preset = env.presetURL {
            await updateServerURL(preset)
        } else {
            serverEnvironment = .custom
        }
    }

    func login(username: String, password: String) async throws {
        busy = true
        defer { busy = false }
        let response: SessionResponse = try await api.post("/session", body: [
            "action": "login",
            "username": username.trimmingCharacters(in: .whitespacesAndNewlines),
            "password": password,
        ])
        applyAccount(response.account)
        refreshToken += 1
    }

    func register(username: String, password: String, inviteCode: String) async throws {
        busy = true
        defer { busy = false }
        let response: SessionResponse = try await api.post("/session", body: [
            "action": "register",
            "username": username.trimmingCharacters(in: .whitespacesAndNewlines),
            "password": password,
            "inviteCode": inviteCode.trimmingCharacters(in: .whitespacesAndNewlines),
        ])
        applyAccount(response.account)
        refreshToken += 1
    }

    func logout() async {
        audio.stop()
        busy = true
        defer { busy = false }
        _ = try? await api.post("/session", body: ["action": "logout"]) as SessionResponse
        activeStudy = nil
        selectedTab = .today
        applyAccount(nil)
    }

    func saveProfile(_ payload: ProfileSavePayload) async throws {
        busy = true
        defer { busy = false }
        var body: [String: Any] = [
            "goals": payload.goals,
            "minutes": payload.minutes,
            "domains": payload.domains,
            "showLearningActivity": payload.showLearningActivity,
        ]
        if let electives = payload.includeAdvancedElectives {
            body["includeAdvancedElectives"] = electives
        }
        if let supplemental = payload.supplementalLevels {
            body["supplementalLevels"] = supplemental.map(\.rawValue)
        }
        // Only send one of startingLevel or changeStartingLevel
        if let changed = payload.changeStartingLevel {
            body["changeStartingLevel"] = changed.rawValue
        } else if let starting = payload.startingLevel {
            body["startingLevel"] = starting.rawValue
        }
        let response: SessionResponse = try await api.post("/profile", body: body)
        applyAccount(response.account)
        refreshToken += 1
    }

    func handlePossibleAuthError(_ error: Error) {
        if let apiError = error as? CurveAPIError, apiError.isAuthRequired {
            audio.stop()
            activeStudy = nil
            applyAccount(nil)
        }
    }

    func openStudy(_ destination: StudyDestination) {
        audio.stop()
        activeStudy = destination
    }

    func exitStudy() {
        audio.stop()
        activeStudy = nil
        refreshToken += 1
    }

    private func applyAccount(_ newAccount: Account?) {
        account = newAccount
        if let newAccount {
            authPhase = newAccount.profile == nil ? .needsProfile : .ready
        } else {
            authPhase = .unauthenticated
        }
    }
}

enum CurveDateFormatter {
    private static let isoFractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let isoStandard: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static func parseISO(_ value: String) -> Date? {
        isoFractional.date(from: value) ?? isoStandard.date(from: value)
    }

    static func formatReviewTime(_ iso: String) -> String {
        guard let date = parseISO(iso) else { return iso }
        if date <= Date() { return "已到期" }
        let df = DateFormatter()
        df.locale = Locale(identifier: "zh_CN")
        df.timeZone = TimeZone(identifier: "Asia/Shanghai")
        df.dateFormat = "M月d日 HH:mm"
        return df.string(from: date)
    }

    static func formatShortDate(_ iso: String) -> String {
        guard let date = parseISO(iso) else { return iso }
        let df = DateFormatter()
        df.locale = Locale(identifier: "zh_CN")
        df.timeZone = TimeZone(identifier: "Asia/Shanghai")
        df.dateFormat = "yyyy年M月d日"
        return df.string(from: date)
    }

    static func formatCalendarDay(_ yyyyMMdd: String) -> String {
        let parts = yyyyMMdd.split(separator: "-")
        guard parts.count == 3, let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]) else {
            return yyyyMMdd
        }
        return "\(y)年\(m)月\(d)日"
    }
}
