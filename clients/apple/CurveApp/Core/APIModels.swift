import Foundation

// MARK: - Error & Account

struct APIErrorBody: Decodable {
    let error: String
}

struct SessionResponse: Decodable {
    let account: Account?
}

struct Account: Decodable, Equatable {
    let username: String
    let profile: Profile?
}

enum LearningStartingLevel: String, Codable, CaseIterable, Identifiable, Equatable {
    case beginner
    case N5
    case N4
    case N3
    case N2
    case N1

    var id: String { rawValue }
    var label: String {
        switch self {
        case .beginner: return "从假名入门"
        case .N5: return "已会假名，从 N5 开始"
        case .N4: return "已学过 N5，从 N4 开始"
        case .N3: return "已学过 N4，从 N3 开始"
        case .N2: return "从 N2 开始"
        case .N1: return "从 N1 开始"
        }
    }

    var rank: Int {
        switch self {
        case .beginner: return 0
        case .N5: return 1
        case .N4: return 2
        case .N3: return 3
        case .N2: return 4
        case .N1: return 5
        }
    }

    static func startsAtOrAbove(_ start: LearningStartingLevel?, _ threshold: LearningStartingLevel) -> Bool {
        guard let start, start != .beginner else { return false }
        return start.rank >= threshold.rank
    }

    static func isSupplementalLevel(_ start: LearningStartingLevel?, _ level: LearningStartingLevel) -> Bool {
        guard let start, level != .beginner, level != .N1 else { return false }
        return start != level && startsAtOrAbove(start, level)
    }
}

enum ThemePreference: String, Codable, CaseIterable, Identifiable, Equatable {
    case system
    case light
    case dark

    var id: String { rawValue }
    var label: String {
        switch self {
        case .system: return "跟随系统"
        case .light: return "浅色"
        case .dark: return "深色"
        }
    }
}

struct Profile: Codable, Equatable {
    let goals: [String]
    let minutes: Int
    let domains: [String]
    let showLearningActivity: Bool
    let includeAdvancedElectives: Bool?
    let supplementalLevels: [LearningStartingLevel]?
    let startingLevel: LearningStartingLevel?
    let formalStartingLevel: LearningStartingLevel?

    var effectiveStartingLevel: LearningStartingLevel? {
        formalStartingLevel ?? startingLevel
    }

    init(
        goals: [String],
        minutes: Int,
        domains: [String],
        showLearningActivity: Bool,
        includeAdvancedElectives: Bool? = nil,
        supplementalLevels: [LearningStartingLevel]? = nil,
        startingLevel: LearningStartingLevel? = nil,
        formalStartingLevel: LearningStartingLevel? = nil
    ) {
        self.goals = goals
        self.minutes = minutes
        self.domains = domains
        self.showLearningActivity = showLearningActivity
        self.includeAdvancedElectives = includeAdvancedElectives
        self.supplementalLevels = supplementalLevels
        self.startingLevel = startingLevel
        self.formalStartingLevel = formalStartingLevel
    }
}

struct ProfileSavePayload: Equatable {
    let goals: [String]
    let minutes: Int
    let domains: [String]
    let showLearningActivity: Bool
    let includeAdvancedElectives: Bool?
    let supplementalLevels: [LearningStartingLevel]?
    let startingLevel: LearningStartingLevel?
    let changeStartingLevel: LearningStartingLevel?
}

enum LearningGoal: String, CaseIterable, Identifiable {
    case jlpt, gaokao, career, life, hobby
    var id: String { rawValue }
    var label: String {
        switch self {
        case .jlpt: return "考级"
        case .gaokao: return "高考"
        case .career: return "就业"
        case .life: return "生活"
        case .hobby: return "爱好"
        }
    }
}

// MARK: - Kana Chart (/api/v1/kana)

struct KanaChart: Decodable, Equatable {
    let basic: [KanaChartRow]
    let marked: [KanaChartRow]
    let nasal: KanaChartEntry
}

struct KanaChartRow: Decodable, Equatable, Identifiable {
    let heading: String
    let cells: [KanaChartEntry?]
    var id: String { heading }
}

struct KanaChartEntry: Decodable, Equatable, Identifiable {
    let hiragana: String
    let katakana: String
    let reading: String
    let inputKey: String?
    let hiraganaOrigin: String
    let katakanaOrigin: String
    let audio: String
    var id: String { hiragana }

    static func shortOrigin(_ origin: String) -> String {
        if let range = origin.range(of: "（") {
            return "\(origin[..<range.lowerBound])*"
        }
        return origin.contains("异说") ? "异说*" : origin
    }
}

// MARK: - Kana Study (/api/v1/study & /api/v1/katakana)

struct KanaBudget: Decodable, Equatable {
    let remainingSeconds: Int
    let exhausted: Bool
    let extraReviewAvailable: Bool
}

struct FormalTodayPlan: Decodable, Equatable {
    struct Review: Decodable, Equatable {
        let available: Int
        let outstanding: Int
        let inProgress: Bool?
        let sharedInProgress: Bool?
        let extraAvailable: Bool?
    }
    let review: Review
    let newStudyAvailable: Bool
    let lessonInProgress: Bool?
}

struct KanaStudyState: Decodable, Equatable {
    let day: String
    let starterEnabled: Bool
    let starterReviewEnabled: Bool?
    let katakanaEligible: Bool
    let n5StudyEnabled: Bool?
    let n4StudyEnabled: Bool?
    let n3StudyEnabled: Bool?
    let n2StudyEnabled: Bool?
    let n1StudyEnabled: Bool?
    let regularMaterialEnabled: Bool?
    let formalToday: FormalTodayPlan?
    let enabled: Bool?
    let eligible: Bool?
    let due: Int
    let newItems: Int
    let dailyCompleted: Bool
    let kanaBudget: KanaBudget?
    let exitResult: KanaExitResult?
    let lesson: KanaLesson?
    let progress: KanaProgress
}

struct KanaExitResult: Decodable, Equatable {
    let correct: Int
    let total: Int
    let averageMs: Double
    let passed: Bool
}

struct KanaLesson: Decodable, Equatable {
    let id: String
    let mode: String // "daily" | "exit"
    let position: Int
    let total: Int
    let question: KanaQuestion?
}

struct KanaProgress: Decodable, Equatable {
    let recognition: Int
    let listening: Int
    let recognitionVerified: Int
    let listeningVerified: Int
    let total: Int
    let nextDue: String?
    let reviewed: Int
    let learned: Int
    let levelReady: Bool
    let exitPassed: Bool
    let kanaGraduated: Bool
}

struct KanaQuestion: Decodable, Equatable, Identifiable {
    let id: String
    let kind: String // learn | read | listen | contrast | word | exit
    let reviewPreview: Bool?
    let prompt: String?
    let reading: String?
    let audio: String?
    let options: [String]?
    let origin: String?
    let hint: String?
    let pairedKana: String?
    let meaning: String?
    let readingFocus: KanaReadingFocus?
    let sokuon: SokuonFocus?
}

struct KanaReadingFocus: Decodable, Equatable {
    struct Word: Decodable, Equatable {
        let kana: String
        let romaji: String
        let meaning: String
    }
    struct Example: Decodable, Equatable {
        let kana: String
        let text: String?
        let romaji: String?
        let meaning: String
        let audio: String?
    }
    let kana: String
    let isolatedReading: String
    let particleReading: String
    let role: String
    let word: Word
    let example: Example?
    let reminder: String?
}

struct SokuonFocus: Decodable, Equatable {
    struct Example: Decodable, Equatable, Identifiable {
        let kana: String
        let text: String
        let meaning: String
        let audio: String
        var id: String { kana }
    }
    let id: String
    let title: String
    let paragraphs: [String]
    let examples: [Example]

    enum CodingKeys: String, CodingKey { case id, title, paragraphs, examples }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        examples = try c.decode([Example].self, forKey: .examples)
        // Support both plain string (v1 OpenAPI) and rich part array fallback
        if let str = try? c.decode(String.self, forKey: .title) {
            title = str
        } else if let parts = try? c.decode([RichTextPart].self, forKey: .title) {
            title = parts.map(\.plainText).joined()
        } else {
            title = "促音"
        }
        if let strs = try? c.decode([String].self, forKey: .paragraphs) {
            paragraphs = strs
        } else if let paraParts = try? c.decode([[RichTextPart]].self, forKey: .paragraphs) {
            paragraphs = paraParts.map { $0.map(\.plainText).joined() }
        } else {
            paragraphs = []
        }
    }
}

private enum RichTextPart: Decodable {
    case text(String)
    case ja(String)
    case key(String)

    var plainText: String {
        switch self {
        case .text(let s), .ja(let s), .key(let s): return s
        }
    }

    enum CodingKeys: String, CodingKey { case ja, key }

    init(from decoder: Decoder) throws {
        if let single = try? decoder.singleValueContainer(), let s = try? single.decode(String.self) {
            self = .text(s)
            return
        }
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if let ja = try c.decodeIfPresent(String.self, forKey: .ja) {
            self = .ja(ja)
        } else if let key = try c.decodeIfPresent(String.self, forKey: .key) {
            self = .key(key)
        } else {
            self = .text("")
        }
    }
}

struct KanaStudyFeedback: Decodable, Equatable {
    let correct: Bool
    let answer: String
    let hint: String?
    let audio: String?
    let readingFocus: KanaReadingFocus?
}

struct KanaStudyResult: Decodable, Equatable {
    let state: KanaStudyState
    let feedback: KanaStudyFeedback?
}

// MARK: - Progress & Activity (/api/v1/progress)

struct ActivityDay: Decodable, Equatable, Identifiable {
    let date: String
    let newItems: Int
    let answers: Int
    let reviews: Int
    let intensity: Int
    var id: String { date }
}

struct TodayActivityResponse: Decodable, Equatable {
    let today: ActivityDay
}

struct FormalStudyProgress: Decodable, Equatable {
    struct Dimension: Decodable, Equatable, Identifiable {
        let dimension: String
        let assessed: Int
        let mastered: Int
        var id: String { dimension }
    }
    struct Comparison: Decodable, Equatable {
        let strength: String
        let weakness: String
        let comparable: Int
        let fewer: Int
    }
    let dimensions: [Dimension]
    let comparison: Comparison?
}

struct LearningOverview: Decodable, Equatable {
    struct Activity: Decodable, Equatable {
        let today: ActivityDay
        let days: [ActivityDay]
    }
    struct Phases: Decodable, Equatable {
        struct KanaPhaseInfo: Decodable, Equatable {
            let total: Int
            let recognitionVerified: Int
            let listeningVerified: Int
            let levelReady: Bool
            let exitPassed: Bool
            let kanaGraduated: Bool
        }
        struct StarterPhaseInfo: Decodable, Equatable {
            let eligible: Bool
            let completed: Int
            let total: Int
        }
        let kana: KanaPhaseInfo
        let starter: StarterPhaseInfo?
        let katakana: KanaPhaseInfo?
    }
    struct N5Progress: Decodable, Equatable {
        let mastered: Int
        let learning: Int
        let unlearned: Int
        let unavailable: Int
        let total: Int
        let percent: Double
        let nextDue: String?
        let groups: [ProgressGroup]
    }

    let activity: Activity
    let phases: Phases
    let n5: N5Progress
    let formalStudyLevel: LearningStartingLevel?
    let formalStudy: FormalStudyProgress?
}

struct ProgressGroup: Decodable, Equatable, Identifiable {
    struct Dimension: Decodable, Equatable, Identifiable {
        let label: String
        let mastered: Int
        let total: Int
        var id: String { label }
    }
    struct Item: Decodable, Equatable, Identifiable {
        let id: String
        let label: String
        let state: String // mastered | learning | unlearned | unavailable
        let detail: String?
    }
    struct WordPractice: Decodable, Equatable {
        let dimension: String
        let comparedWith: String
        let fewer: Int
    }

    let id: String
    let label: String
    let mastered: Int
    let learning: Int
    let unlearned: Int
    let unavailable: Int
    let total: Int
    let dimensions: [Dimension]
    let items: [Item]
    let wordPractice: WordPractice?

    func count(for state: String) -> Int {
        switch state {
        case "mastered": return mastered
        case "learning": return learning
        case "unlearned": return unlearned
        case "unavailable": return unavailable
        default: return 0
        }
    }
}

// MARK: - Starter Lessons (/api/v1/starter)

struct StarterLessonSummary: Decodable, Equatable, Identifiable {
    let id: String
    let title: String
    let number: Int
    let optional: Bool?
}

struct StarterOptionalInfo: Decodable, Equatable {
    let total: Int
    let completed: Int
    let nextLesson: StarterLessonSummary?
}

struct StarterState: Decodable, Equatable {
    let eligible: Bool
    let total: Int
    let completed: Int
    let lesson: StarterLesson?
    let nextLesson: StarterLessonSummary?
    let optional: StarterOptionalInfo?
}

struct StarterLesson: Decodable, Equatable, Identifiable {
    let id: String
    let title: String
    let number: Int
    let version: Int
    let optional: Bool?
    let step: StarterStep
}

struct StarterWord: Decodable, Equatable, Identifiable {
    let reading: String
    let meaning: String
    let audio: String?
    let alternateReadings: [String]?
    var id: String { "\(reading)-\(meaning)" }
}

struct StarterPattern: Decodable, Equatable, Identifiable {
    let pattern: String
    let meaning: String
    var id: String { "\(pattern)-\(meaning)" }
}

struct StarterWordLookup: Decodable, Equatable, Identifiable {
    struct Details: Decodable, Equatable {
        let reading: String
        let meaning: String
        let declaredUntil: String?
    }
    let id: String
    let text: String
    let readingMastered: Bool
    let details: Details?
}

enum StarterDialoguePart: Decodable, Equatable, Identifiable {
    case text(String)
    case item(String)

    var id: String {
        switch self {
        case .text(let s): return "t:\(s)"
        case .item(let i): return "i:\(i)"
        }
    }

    enum CodingKeys: String, CodingKey { case itemId }

    init(from decoder: Decoder) throws {
        if let single = try? decoder.singleValueContainer(), let s = try? single.decode(String.self) {
            self = .text(s)
            return
        }
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self = .item(try c.decode(String.self, forKey: .itemId))
    }
}

struct StarterDialogueLine: Decodable, Equatable {
    let reading: String
    let zh: String
    let audio: String
    let lookups: [StarterWordLookup]?
    let parts: [StarterDialoguePart]?
}

struct ChineseUsageNote: Decodable, Equatable, Identifiable {
    let id: String
    let form: String
    let reading: String
    let meaning: String
    let hint: String
}

struct StarterSourceSentence: Decodable, Equatable {
    let text: String
    let reading: String
}

struct StarterStep: Decodable, Equatable {
    let kind: String // listen | read | word | word-result | dictation | dictation-result | substitution | substitution-result | complete
    let audioList: [String]?
    let audioSingle: String?
    let dialogue: [StarterDialogueLine]?
    let words: [StarterWord]?
    let patterns: [StarterPattern]?
    let resumeAt: String?
    let showLookupNotice: Bool?
    let prompt: String?
    let incorrect: Bool?
    let revealed: Bool?
    let sourceSentence: StarterSourceSentence?
    let patternHint: String?
    let text: String?
    let next: String?
    let reading: String?
    let meaning: String?
    let alternateReadings: [String]?
    let zh: String?
    let chineseUsageNotes: [ChineseUsageNote]?
    let lessonNotes: [String]?

    enum CodingKeys: String, CodingKey {
        case kind, audio, dialogue, words, patterns, resumeAt, showLookupNotice
        case prompt, incorrect, revealed, sourceSentence, patternHint, text, next, reading, meaning, alternateReadings, zh
        case chineseUsageNotes, lessonNotes
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decode(String.self, forKey: .kind)
        if let list = try? c.decode([String].self, forKey: .audio) {
            audioList = list
            audioSingle = nil
        } else if let single = try? c.decode(String.self, forKey: .audio) {
            audioList = nil
            audioSingle = single
        } else {
            audioList = nil
            audioSingle = nil
        }
        dialogue = try c.decodeIfPresent([StarterDialogueLine].self, forKey: .dialogue)
        words = try c.decodeIfPresent([StarterWord].self, forKey: .words)
        patterns = try c.decodeIfPresent([StarterPattern].self, forKey: .patterns)
        resumeAt = try c.decodeIfPresent(String.self, forKey: .resumeAt)
        showLookupNotice = try c.decodeIfPresent(Bool.self, forKey: .showLookupNotice)
        prompt = try c.decodeIfPresent(String.self, forKey: .prompt)
        incorrect = try c.decodeIfPresent(Bool.self, forKey: .incorrect)
        revealed = try c.decodeIfPresent(Bool.self, forKey: .revealed)
        sourceSentence = try c.decodeIfPresent(StarterSourceSentence.self, forKey: .sourceSentence)
        patternHint = try c.decodeIfPresent(String.self, forKey: .patternHint)
        text = try c.decodeIfPresent(String.self, forKey: .text)
        next = try c.decodeIfPresent(String.self, forKey: .next)
        reading = try c.decodeIfPresent(String.self, forKey: .reading)
        meaning = try c.decodeIfPresent(String.self, forKey: .meaning)
        alternateReadings = try c.decodeIfPresent([String].self, forKey: .alternateReadings)
        zh = try c.decodeIfPresent(String.self, forKey: .zh)
        chineseUsageNotes = try c.decodeIfPresent([ChineseUsageNote].self, forKey: .chineseUsageNotes)
        lessonNotes = try c.decodeIfPresent([String].self, forKey: .lessonNotes)
    }
}

// MARK: - Starter Concepts, Replay, Review

struct StarterConceptState: Decodable, Equatable {
    struct Concept: Decodable, Equatable, Identifiable {
        struct Example: Decodable, Equatable {
            let reading: String
            let zh: String
            let audio: String
        }
        struct Check: Decodable, Equatable, Identifiable {
            let id: String
            let prompt: String
            let options: [String]
        }
        let id: String
        let title: String
        let body: String
        let examples: [Example]
        let check: Check?
        let state: String // unread | read
        let suggested: String? // learn | revisit | null
        let lessonIds: [String]
    }
    struct Explanation: Decodable, Equatable, Identifiable {
        let id: String
        let kind: String // word | grammar
        let label: String
        let meaning: String
    }
    struct Reading: Decodable, Equatable, Identifiable {
        struct Line: Decodable, Equatable, Identifiable {
            let id: String
            let speaker: String
            let text: String
            let reading: String
            let zh: String
        }
        let id: String
        let title: String
        let lines: [Line]
    }
    let concepts: [Concept]
    let explanations: [Explanation]?
    let readings: [Reading]?
}

struct StarterConceptResult: Decodable, Equatable {
    let state: StarterConceptState
    let correct: Bool?
}

struct StarterReplayState: Decodable, Equatable {
    struct Item: Decodable, Equatable, Identifiable {
        let lessonId: String
        let title: String
        let playedAt: String
        let audio: [String]
        var id: String { lessonId }
    }
    let replays: [Item]
}

struct StarterReviewPreview: Decodable, Equatable, Identifiable {
    struct Card: Decodable, Equatable {
        let text: String
        let reading: String
        let meaning: String
        let audio: String?
    }
    let id: String
    let cards: [Card]
}

struct StarterReviewState: Decodable, Equatable {
    struct Session: Decodable, Equatable {
        let id: String
        let position: Int
        let total: Int
        let preview: StarterReviewPreview?
        let question: StarterReviewQuestion?
    }
    let due: Int
    let nextDue: String?
    let session: Session?
}

struct StarterReviewOption: Decodable, Equatable, Identifiable {
    let id: String
    let label: String
}

struct StarterReviewQuestion: Decodable, Equatable, Identifiable {
    let id: String
    let kind: String // listen | produce | read | grammar-connection | grammar-production
    let audio: String?
    let options: [StarterReviewOption]?
    let prompt: String?
    let hint: String?
    let consonantHint: String?
}

struct StarterReviewFeedback: Decodable, Equatable {
    let correct: Bool
    let text: String
    let reading: String
    let meaning: String
    let nextDue: String?
    let kind: String?
    let wordId: String?
    let declaredUntil: String?
    let alternateReadings: [String]?
}

struct StarterReviewResult: Decodable, Equatable {
    let state: StarterReviewState
    let feedback: StarterReviewFeedback?
    let nextDue: String?
}

// MARK: - N5 Study (/api/v1/n5-study)

struct N5State: Decodable, Equatable {
    struct Progress: Decodable, Equatable {
        let covered: Int
        let mastered: Int
        let total: Int
    }
    struct Session: Decodable, Equatable {
        let id: String
        let completed: Int
        let total: Int
        let estimatedSeconds: Int
        let step: N5Step
    }
    struct Resource: Decodable, Equatable, Identifiable {
        struct Check: Decodable, Equatable {
            let prompt: String
            let accepted: [String]
            let options: [String]?
        }
        let id: String
        let title: String
        let body: String
        let examples: [N5Example]?
        let checks: [Check]?
    }

    let phase: String // locked | ready | active | done
    let day: String?
    let budgetMinutes: Int?
    let katakanaPending: Bool?
    let remainingNewItems: Int?
    let progress: Progress?
    let session: Session?
    let resources: [Resource]?
}

// MARK: - N4 / N3 / N2 / N1 & Formal Review (/api/v1/n4-study .. /n1-study, /formal-review)

enum CourseLevel: String, Hashable {
    case n4 = "N4"
    case n3 = "N3"
    case n2 = "N2"
    case n1 = "N1"
    case review = "review"

    var endpoint: String {
        switch self {
        case .n4: return "/n4-study"
        case .n3: return "/n3-study"
        case .n2: return "/n2-study"
        case .n1: return "/n1-study"
        case .review: return "/formal-review"
        }
    }

    var title: String {
        switch self {
        case .n4: return "N4 课程"
        case .n3: return "N3 文字课程"
        case .n2: return "N2 文字课程"
        case .n1: return "N1 文字课程"
        case .review: return "今日复习"
        }
    }

    var isMixed: Bool { self == .review }
    var isTextOnly: Bool { self == .n3 || self == .n2 || self == .n1 }
    var isAdvanced: Bool { self == .n2 || self == .n1 }
    var startingLevel: LearningStartingLevel? {
        switch self {
        case .n4: return .N4
        case .n3: return .N3
        case .n2: return .N2
        case .n1: return .N1
        case .review: return nil
        }
    }
}

struct CourseStudyState: Decodable, Equatable {
    struct LessonRef: Decodable, Equatable, Identifiable {
        let id: String
        let title: String
        let status: String // locked | ready | active | done
    }
    struct Module: Decodable, Equatable, Identifiable {
        let id: String
        let title: String
        let elective: Bool?
        let lessons: [LessonRef]
    }
    struct NewStudyQuota: Decodable, Equatable {
        let remaining: Int
        let nextLessonSize: Int
        let timeAvailable: Bool?
        let continuing: Bool?
    }
    struct Session: Decodable, Equatable {
        let id: String
        let mode: String // lesson | review
        let lessonId: String?
        let title: String
        let cursor: Int
        let total: Int
        let step: CourseStudyStep
    }

    let phase: String // locked | ready | active | done
    let modules: [Module]
    let due: Int
    let outstandingDue: Int?
    let lowImportanceDue: Int?
    let extraReviewAvailable: Bool?
    let newStudy: NewStudyQuota?
    let session: Session?
}

struct CourseExample: Decodable, Equatable {
    let text: String
    let reading: String
    let meaning: String
    let role: String?
    let audio: String?
}

struct CourseCard: Decodable, Equatable, Identifiable {
    let id: String
    let kind: String // vocabulary | grammar | contrast | scene | kanji
    let title: String
    let reading: String?
    let explanation: String
    let importance: String? // high | normal | low
    let zhTrap: String?
    let pointIds: [String]?
    let audio: String?
    let examples: [CourseExample]
}

struct CourseAudioClip: Decodable, Equatable {
    let role: String?
    let audio: String
}

struct CourseQuestion: Decodable, Equatable, Identifiable {
    let id: String
    let kind: String // choice | text | reading
    let prompt: String
    let options: [String]?
    let audio: String?
    let audioClips: [CourseAudioClip]?
    let level: String?
    let hint: String?
    let consonantHint: String?
    let targetExpression: Bool?
    let inputFormat: String? // letter-order
}

struct CourseStudyFeedback: Decodable, Equatable {
    let correct: Bool
    let message: String
    let accepted: [String]?
}

struct CourseStudyStep: Decodable, Equatable, Identifiable {
    let id: String
    let kind: String // card | question
    let card: CourseCard?
    let canDeclareMastered: Bool?
    let startsPractice: Bool?
    let reviewPreview: Bool?
    let question: CourseQuestion?
    let feedback: CourseStudyFeedback?

    func advanceLabel(hasNextStep: Bool) -> String {
        if !hasNextStep { return "完成" }
        return (kind == "card" && startsPractice == true) ? "开始练习" : "继续"
    }
}

struct N5Step: Decodable, Equatable, Identifiable {
    struct Question: Decodable, Equatable, Identifiable {
        let id: String
        let prompt: String
        let kind: String // choice | input
        let hint: String?
        let consonantHint: String?
        let targetExpression: Bool?
        let options: [StarterReviewOption]?
        let audio: String?
    }
    struct Feedback: Decodable, Equatable {
        let correct: Bool
        let message: String
        let answer: String?
    }

    let id: String
    let kind: String // learn | practice | review
    let title: String
    let reading: String?
    let meaning: String?
    let audio: String?
    let explanation: String?
    let examples: [N5Example]?
    let canDeclareMastered: Bool?
    let reviewPreview: Bool?
    let startsPractice: Bool?
    let question: Question?
    let feedback: Feedback?
}

struct N5Example: Decodable, Equatable {
    let text: String
    let reading: String
    let translation: String
    let audio: String?
}

// MARK: - Regular Reading & Practice (/api/v1/regular-material, /api/v1/regular-practice)

struct RegularReadingState: Decodable, Equatable {
    struct Summary: Decodable, Equatable {
        struct Comprehension: Decodable, Equatable {
            let correct: Int
            let answered: Int
        }
        let day: String
        let comprehension: Comprehension
        let introduced: [String]
        let verified: [String]
        let missedReviews: [String]
        let help: [String]
    }
    let phase: String // locked | unavailable | idle | preparing | failed | ready | active | done
    let lesson: RegularReadingLesson?
    let summary: Summary?
}

struct RegularReadingLesson: Decodable, Equatable, Identifiable {
    struct Line: Decodable, Equatable {
        let text: String
        let reading: String
    }
    struct ComprehensionQuestion: Decodable, Equatable {
        let prompt: String
        let options: [StarterReviewOption]
        let selected: String?
        let correct: Bool?
        let correctOption: String?
    }
    let id: String
    let step: String // read | practice
    let kind: String // sentence | dialogue | passage
    let lines: [Line]
    let comprehension: [ComprehensionQuestion]
    let productionPrompt: String?
}

struct RegularPracticeState: Decodable, Equatable {
    struct Production: Decodable, Equatable {
        struct Reference: Decodable, Equatable {
            let text: String
            let reading: String
        }
        let step: String // draft | revision | reviewed
        let hint: String?
        let correct: Bool?
        let reference: Reference?
        let explanation: String?
    }
    struct Followup: Decodable, Equatable {
        let topic: String
        let answer: String?
    }
    let production: Production?
    let followup: Followup?
}

// MARK: - Fixed Listening (/api/v1/regular-listening/*)

struct FixedListeningCatalog: Decodable, Equatable {
    struct Material: Decodable, Equatable, Identifiable {
        let id: String
        let title: String
        let version: String
        let audio: String
        let playedAt: String?
        let hasExercises: Bool?
    }
    struct Preparation: Decodable, Equatable, Identifiable {
        let id: String
        let form: String
        let reading: String
        let meaning: String
        let usage: String
        let prompt: String
        let options: [String]
    }
    let eligible: Bool
    let materials: [Material]
    let preparation: [Preparation]?
}

struct FixedListeningReceiptResponse: Decodable, Equatable {
    let playedAt: String
}

struct FixedListeningPreparationResult: Decodable, Equatable {
    let correct: Bool
    let state: FixedListeningCatalog
}

struct FixedListeningTranscript: Decodable, Equatable {
    struct Exercise: Decodable, Equatable {
        let prompt: String
        let accepted: [String]
        let options: [String]?
    }
    let text: String
    let reading: String
    let zh: String
    let exercises: [Exercise]?
}

// MARK: - Misc Responses

struct HealthResponse: Decodable {
    let status: String
}

struct ContentIssueResponse: Decodable {
    let saved: Bool
}

struct ReplayRecordResponse: Decodable {
    let recorded: Bool
}

// MARK: - Content Issue Input & Location

struct ContentIssueInput: Equatable {
    static let maxLength = 600
    var submitted: String?
    var draft: String?

    var hasContent: Bool { submitted != nil || draft != nil }

    func toDictionary() -> [String: Any]? {
        guard hasContent else { return nil }
        var dict: [String: Any] = [:]
        if let submitted { dict["submitted"] = String(submitted.prefix(Self.maxLength)) }
        if let draft { dict["draft"] = String(draft.prefix(Self.maxLength)) }
        return dict
    }
}

enum ContentIssueLocation: Equatable {
    case starter(lessonId: String, version: Int)
    case formal(scope: String, sessionId: String, stepId: String)

    var resetIdentity: String {
        switch self {
        case .starter(let lessonId, let version): return "starter:\(lessonId):\(version)"
        case .formal(let scope, let sessionId, let stepId): return "formal:\(scope):\(sessionId):\(stepId)"
        }
    }

    func baseDictionary() -> [String: Any] {
        switch self {
        case .starter(let lessonId, let version):
            return ["lessonId": lessonId, "version": version]
        case .formal(let scope, let sessionId, let stepId):
            return ["scope": scope, "sessionId": sessionId, "stepId": stepId]
        }
    }
}

// MARK: - Media Recommendations (Synced from content/media-recommendations.json)

struct MediaRecommendation: Decodable, Equatable, Identifiable {
    struct LinkItem: Decodable, Equatable, Identifiable {
        let label: String
        let url: String
        var id: String { url }
    }
    struct DoubanInfo: Decodable, Equatable {
        let score: Double
        let url: String
        let checkedOn: String
    }

    let id: String
    let titleZh: String
    let titleJa: String
    let format: String // series | film | other
    let medium: String // live-action | animation | other
    let tags: [String]
    let listeningDifficulty: String? // easy | medium | hard
    let description: String
    let viewingStatus: String? // watched | unwatched
    let douban: DoubanInfo?
    let watchLinks: [LinkItem]?
    let sources: [LinkItem]?

    var categoryLabel: String {
        if format == "other" { return "其他" }
        if medium == "animation" { return format == "film" ? "动画电影" : "动漫" }
        return format == "film" ? "电影" : "日剧"
    }

    var listeningDifficultyLabel: String? {
        switch listeningDifficulty {
        case "easy": return "较易"
        case "medium": return "中等"
        case "hard": return "较难"
        default: return nil
        }
    }

    func matches(category: String, tags selectedTags: Set<String>, difficulty: String) -> Bool {
        let categoryMatch: Bool = {
            switch category {
            case "drama": return format == "series" && medium == "live-action"
            case "film": return format == "film"
            case "anime": return format != "other" && medium == "animation"
            case "other": return format == "other"
            default: return true
            }
        }()
        let tagsMatch = selectedTags.allSatisfy { tags.contains($0) }
        let diffMatch = difficulty == "all" || listeningDifficulty == difficulty
        return categoryMatch && tagsMatch && diffMatch
    }
}

enum MediaRecommendationsLoader {
    static func loadBundled() -> [MediaRecommendation] {
        guard let url = Bundle.main.url(forResource: "media-recommendations", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let works = try? JSONDecoder().decode([MediaRecommendation].self, from: data) else {
            return []
        }
        return works
    }
}
