package com.curvejp.app.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

@Serializable
data class APIErrorBody(val error: String = "")

@Serializable
data class HealthResponse(val status: String = "")

@Serializable
data class SessionResponse(val account: Account? = null)

@Serializable
data class Account(
    val username: String,
    val profile: Profile? = null,
)

enum class ThemePreference(val id: String, val label: String) {
    SYSTEM("system", "跟随系统"),
    LIGHT("light", "浅色"),
    DARK("dark", "深色");

    companion object {
        fun fromId(id: String?): ThemePreference = entries.find { it.id == id } ?: SYSTEM
    }
}

@Serializable
data class Profile(
    val goals: List<String>,
    val minutes: Int,
    val domains: List<String>,
    val showLearningActivity: Boolean = false,
    val includeAdvancedElectives: Boolean? = null,
    val supplementalLevels: List<String>? = null,
    val startingLevel: String? = null,
    val formalStartingLevel: String? = null,
) {
    val effectiveStartingLevel: LearningStartingLevel?
        get() = LearningStartingLevel.fromId(formalStartingLevel ?: startingLevel)
}

data class ProfileSavePayload(
    val goals: List<String>,
    val minutes: Int,
    val domains: List<String>,
    val showLearningActivity: Boolean,
    val includeAdvancedElectives: Boolean? = null,
    val supplementalLevels: List<LearningStartingLevel>? = null,
    val startingLevel: LearningStartingLevel? = null,
    val changeStartingLevel: LearningStartingLevel? = null,
)

enum class LearningStartingLevel(val id: String, val label: String, val rank: Int) {
    BEGINNER("beginner", "从假名入门", 0),
    N5("N5", "已会假名，从 N5 开始", 1),
    N4("N4", "已学过 N5，从 N4 开始", 2),
    N3("N3", "已学过 N4，从 N3 开始", 3),
    N2("N2", "从 N2 开始", 4),
    N1("N1", "从 N1 开始", 5);

    companion object {
        fun fromId(id: String?): LearningStartingLevel? = entries.find { it.id == id }
        fun startsAtOrAbove(start: LearningStartingLevel?, threshold: LearningStartingLevel): Boolean =
            start != null && start != BEGINNER && start.rank >= threshold.rank
        fun isSupplementalLevel(start: LearningStartingLevel?, level: LearningStartingLevel): Boolean =
            start != null && level != BEGINNER && level != N1 && start != level && startsAtOrAbove(start, level)
    }
}

enum class LearningGoal(val id: String, val label: String) {
    JLPT("jlpt", "考级"),
    GAOKAO("gaokao", "高考"),
    CAREER("career", "就业"),
    LIFE("life", "生活"),
    HOBBY("hobby", "爱好"),
}

// MARK: - Kana Chart

@Serializable
data class KanaChart(
    val basic: List<KanaChartRow>,
    val marked: List<KanaChartRow>,
    val nasal: KanaChartEntry,
)

@Serializable
data class KanaChartRow(
    val heading: String,
    val cells: List<KanaChartEntry?>,
)

@Serializable
data class KanaChartEntry(
    val hiragana: String,
    val katakana: String,
    val reading: String,
    val inputKey: String? = null,
    val hiraganaOrigin: String,
    val katakanaOrigin: String,
    val audio: String,
) {
    companion object {
        fun shortOrigin(origin: String): String {
            val idx = origin.indexOf('（')
            if (idx >= 0) return "${origin.substring(0, idx)}*"
            return if (origin.contains("异说")) "异说*" else origin
        }
    }
}

// MARK: - Kana Study

@Serializable
data class KanaBudget(
    val remainingSeconds: Int,
    val exhausted: Boolean,
    val extraReviewAvailable: Boolean,
)

@Serializable
data class FormalTodayPlan(
    val review: Review,
    val newStudyAvailable: Boolean,
    val lessonInProgress: Boolean? = null,
) {
    @Serializable
    data class Review(
        val available: Int,
        val outstanding: Int,
        val inProgress: Boolean? = null,
        val sharedInProgress: Boolean? = null,
        val extraAvailable: Boolean? = null,
    )
}

@Serializable
data class KanaStudyState(
    val day: String,
    val starterEnabled: Boolean,
    val starterReviewEnabled: Boolean? = null,
    val katakanaEligible: Boolean,
    val n5StudyEnabled: Boolean? = null,
    val n4StudyEnabled: Boolean? = null,
    val n3StudyEnabled: Boolean? = null,
    val n2StudyEnabled: Boolean? = null,
    val n1StudyEnabled: Boolean? = null,
    val regularMaterialEnabled: Boolean? = null,
    val formalToday: FormalTodayPlan? = null,
    val enabled: Boolean? = null,
    val eligible: Boolean? = null,
    val due: Int,
    val newItems: Int,
    val dailyCompleted: Boolean,
    val kanaBudget: KanaBudget? = null,
    val exitResult: KanaExitResult? = null,
    val lesson: KanaLesson? = null,
    val progress: KanaProgress,
)

@Serializable
data class KanaExitResult(
    val correct: Int,
    val total: Int,
    val averageMs: Double,
    val passed: Boolean,
)

@Serializable
data class KanaLesson(
    val id: String,
    val mode: String,
    val position: Int,
    val total: Int,
    val question: KanaQuestion? = null,
)

@Serializable
data class KanaProgress(
    val recognition: Int,
    val listening: Int,
    val recognitionVerified: Int,
    val listeningVerified: Int,
    val total: Int,
    val nextDue: String? = null,
    val reviewed: Int,
    val learned: Int,
    val levelReady: Boolean,
    val exitPassed: Boolean,
    val kanaGraduated: Boolean,
)

@Serializable
data class KanaQuestion(
    val id: String,
    val kind: String,
    val reviewPreview: Boolean? = null,
    val prompt: String? = null,
    val reading: String? = null,
    val audio: String? = null,
    val options: List<String>? = null,
    val origin: String? = null,
    val hint: String? = null,
    val pairedKana: String? = null,
    val meaning: String? = null,
    val readingFocus: KanaReadingFocus? = null,
    val sokuon: SokuonFocus? = null,
)

@Serializable
data class KanaReadingFocus(
    val kana: String,
    val isolatedReading: String,
    val particleReading: String,
    val role: String,
    val word: Word,
    val example: Example? = null,
    val reminder: String? = null,
) {
    @Serializable
    data class Word(val kana: String, val romaji: String, val meaning: String)

    @Serializable
    data class Example(
        val kana: String,
        val text: String? = null,
        val romaji: String? = null,
        val meaning: String,
        val audio: String? = null,
    )
}

@Serializable
data class SokuonFocus(
    val id: String,
    val title: JsonElement,
    val paragraphs: List<JsonElement> = emptyList(),
    val examples: List<Example> = emptyList(),
) {
    @Serializable
    data class Example(val kana: String, val text: String, val meaning: String, val audio: String)

    val titleText: String get() = flattenRichText(title).ifEmpty { "促音" }
    val paragraphTexts: List<String> get() = paragraphs.map { flattenRichText(it) }.filter { it.isNotEmpty() }

    companion object {
        private fun flattenRichText(el: JsonElement): String = when (el) {
            is JsonPrimitive -> el.contentOrNull ?: ""
            is JsonArray -> el.joinToString("") { flattenRichText(it) }
            is JsonObject -> el["ja"]?.jsonPrimitive?.contentOrNull
                ?: el["key"]?.jsonPrimitive?.contentOrNull
                ?: ""
        }
    }
}

@Serializable
data class KanaStudyFeedback(
    val correct: Boolean,
    val answer: String,
    val hint: String? = null,
    val audio: String? = null,
    val readingFocus: KanaReadingFocus? = null,
)

@Serializable
data class KanaStudyResult(
    val state: KanaStudyState,
    val feedback: KanaStudyFeedback? = null,
)

// MARK: - Progress

@Serializable
data class ActivityDay(
    val date: String,
    val newItems: Int,
    val answers: Int,
    val reviews: Int,
    val intensity: Int,
)

@Serializable
data class TodayActivityResponse(val today: ActivityDay)

@Serializable
data class FormalStudyProgress(
    val dimensions: List<Dimension> = emptyList(),
    val comparison: Comparison? = null,
) {
    @Serializable
    data class Dimension(val dimension: String, val assessed: Int, val mastered: Int)

    @Serializable
    data class Comparison(val strength: String, val weakness: String, val comparable: Int, val fewer: Int)
}

@Serializable
data class LearningOverview(
    val activity: Activity,
    val phases: Phases,
    val n5: N5Progress,
    val formalStudyLevel: String? = null,
    val formalStudy: FormalStudyProgress? = null,
) {
    @Serializable
    data class Activity(val today: ActivityDay, val days: List<ActivityDay>)

    @Serializable
    data class Phases(
        val kana: KanaPhaseInfo,
        val starter: StarterPhaseInfo? = null,
        val katakana: KanaPhaseInfo? = null,
    ) {
        @Serializable
        data class KanaPhaseInfo(
            val total: Int,
            val recognitionVerified: Int,
            val listeningVerified: Int,
            val levelReady: Boolean,
            val exitPassed: Boolean,
            val kanaGraduated: Boolean,
        )

        @Serializable
        data class StarterPhaseInfo(
            val eligible: Boolean,
            val completed: Int,
            val total: Int,
        )
    }

    @Serializable
    data class N5Progress(
        val mastered: Int,
        val learning: Int,
        val unlearned: Int,
        val unavailable: Int,
        val total: Int,
        val percent: Double,
        val nextDue: String? = null,
        val groups: List<ProgressGroup>,
    )
}

@Serializable
data class ProgressGroup(
    val id: String,
    val label: String,
    val mastered: Int,
    val learning: Int,
    val unlearned: Int,
    val unavailable: Int,
    val total: Int,
    val dimensions: List<Dimension> = emptyList(),
    val items: List<Item> = emptyList(),
    val wordPractice: WordPractice? = null,
) {
    @Serializable
    data class Dimension(val label: String, val mastered: Int, val total: Int)

    @Serializable
    data class Item(val id: String, val label: String, val state: String, val detail: String? = null)

    @Serializable
    data class WordPractice(val dimension: String, val comparedWith: String, val fewer: Int)

    fun countFor(state: String): Int = when (state) {
        "mastered" -> mastered
        "learning" -> learning
        "unlearned" -> unlearned
        "unavailable" -> unavailable
        else -> 0
    }
}

// MARK: - Starter Lessons

@Serializable
data class StarterLessonSummary(
    val id: String,
    val title: String,
    val number: Int,
    val optional: Boolean? = null,
)

@Serializable
data class StarterOptionalInfo(
    val total: Int,
    val completed: Int,
    val nextLesson: StarterLessonSummary? = null,
)

@Serializable
data class StarterState(
    val eligible: Boolean,
    val total: Int,
    val completed: Int,
    val lesson: StarterLesson? = null,
    val nextLesson: StarterLessonSummary? = null,
    val optional: StarterOptionalInfo? = null,
)

@Serializable
data class StarterLesson(
    val id: String,
    val title: String,
    val number: Int,
    val version: Int,
    val optional: Boolean? = null,
    val step: StarterStep,
)

@Serializable
data class StarterWord(
    val reading: String,
    val meaning: String,
    val audio: String? = null,
    val alternateReadings: List<String>? = null,
)

@Serializable
data class StarterPattern(val pattern: String, val meaning: String)

@Serializable
data class StarterWordLookup(
    val id: String,
    val text: String,
    val readingMastered: Boolean,
    val details: Details? = null,
) {
    @Serializable
    data class Details(val reading: String, val meaning: String, val declaredUntil: String? = null)
}

@Serializable
data class StarterDialogueLine(
    val reading: String,
    val zh: String,
    val audio: String,
    val lookups: List<StarterWordLookup>? = null,
)

@Serializable
data class ChineseUsageNote(
    val id: String,
    val form: String,
    val reading: String,
    val meaning: String,
    val hint: String,
)

@Serializable
data class StarterSourceSentence(val text: String, val reading: String)

@Serializable
data class StarterStep(
    val kind: String,
    val audio: JsonElement? = null,
    val dialogue: List<StarterDialogueLine>? = null,
    val words: List<StarterWord>? = null,
    val patterns: List<StarterPattern>? = null,
    val resumeAt: String? = null,
    val showLookupNotice: Boolean? = null,
    val prompt: String? = null,
    val incorrect: Boolean? = null,
    val revealed: Boolean? = null,
    val sourceSentence: StarterSourceSentence? = null,
    val patternHint: String? = null,
    val text: String? = null,
    val next: String? = null,
    val reading: String? = null,
    val meaning: String? = null,
    val alternateReadings: List<String>? = null,
    val zh: String? = null,
    val chineseUsageNotes: List<ChineseUsageNote>? = null,
    val lessonNotes: List<String>? = null,
) {
    val audioSingle: String?
        get() = (audio as? JsonPrimitive)?.contentOrNull

    val audioList: List<String>
        get() = (audio as? JsonArray)?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
}

// MARK: - Starter Concepts, Replay, Review

@Serializable
data class StarterConceptState(
    val concepts: List<Concept> = emptyList(),
    val explanations: List<Explanation>? = null,
    val readings: List<Reading>? = null,
) {
    @Serializable
    data class Concept(
        val id: String,
        val title: String,
        val body: String,
        val examples: List<Example> = emptyList(),
        val check: Check? = null,
        val state: String,
        val suggested: String? = null,
        val lessonIds: List<String> = emptyList(),
    ) {
        @Serializable
        data class Example(val reading: String, val zh: String, val audio: String)

        @Serializable
        data class Check(val id: String, val prompt: String, val options: List<String>)
    }

    @Serializable
    data class Explanation(val id: String, val kind: String, val label: String, val meaning: String)

    @Serializable
    data class Reading(val id: String, val title: String, val lines: List<Line>) {
        @Serializable
        data class Line(val id: String, val speaker: String, val text: String, val reading: String, val zh: String)
    }
}

@Serializable
data class StarterConceptResult(val state: StarterConceptState, val correct: Boolean? = null)

@Serializable
data class StarterReplayState(val replays: List<Item> = emptyList()) {
    @Serializable
    data class Item(val lessonId: String, val title: String, val playedAt: String, val audio: List<String>)
}

@Serializable
data class StarterReviewOption(val id: String, val label: String)

@Serializable
data class StarterReviewPreview(
    val id: String,
    val cards: List<Card> = emptyList(),
) {
    @Serializable
    data class Card(
        val text: String,
        val reading: String,
        val meaning: String,
        val audio: String? = null,
    )
}

@Serializable
data class StarterReviewQuestion(
    val id: String,
    val kind: String,
    val audio: String? = null,
    val options: List<StarterReviewOption>? = null,
    val prompt: String? = null,
    val hint: String? = null,
    val consonantHint: String? = null,
)

@Serializable
data class StarterReviewState(
    val due: Int,
    val nextDue: String? = null,
    val session: Session? = null,
) {
    @Serializable
    data class Session(
        val id: String,
        val position: Int,
        val total: Int,
        val preview: StarterReviewPreview? = null,
        val question: StarterReviewQuestion? = null,
    )
}

@Serializable
data class StarterReviewFeedback(
    val correct: Boolean,
    val text: String,
    val reading: String,
    val meaning: String,
    val nextDue: String? = null,
    val kind: String? = null,
    val wordId: String? = null,
    val declaredUntil: String? = null,
    val alternateReadings: List<String>? = null,
)

@Serializable
data class StarterReviewResult(
    val state: StarterReviewState,
    val feedback: StarterReviewFeedback? = null,
    val nextDue: String? = null,
)

// MARK: - N5 Study

@Serializable
data class N5Example(
    val text: String,
    val reading: String,
    val translation: String,
    val audio: String? = null,
)

@Serializable
data class N5Step(
    val id: String,
    val kind: String,
    val title: String,
    val reading: String? = null,
    val meaning: String? = null,
    val audio: String? = null,
    val explanation: String? = null,
    val examples: List<N5Example>? = null,
    val canDeclareMastered: Boolean? = null,
    val reviewPreview: Boolean? = null,
    val startsPractice: Boolean? = null,
    val question: Question? = null,
    val feedback: Feedback? = null,
) {
    @Serializable
    data class Question(
        val id: String,
        val prompt: String,
        val kind: String,
        val hint: String? = null,
        val consonantHint: String? = null,
        val targetExpression: Boolean? = null,
        val options: List<StarterReviewOption>? = null,
        val audio: String? = null,
    )

    @Serializable
    data class Feedback(val correct: Boolean, val message: String, val answer: String? = null)
}

@Serializable
data class N5State(
    val phase: String,
    val day: String? = null,
    val budgetMinutes: Int? = null,
    val katakanaPending: Boolean? = null,
    val remainingNewItems: Int? = null,
    val progress: Progress? = null,
    val session: Session? = null,
    val resources: List<Resource>? = null,
) {
    @Serializable
    data class Progress(val covered: Int, val mastered: Int, val total: Int)

    @Serializable
    data class Session(
        val id: String,
        val completed: Int,
        val total: Int,
        val estimatedSeconds: Int,
        val step: N5Step,
    )

    @Serializable
    data class Resource(
        val id: String,
        val title: String,
        val body: String,
        val examples: List<N5Example>? = null,
        val checks: List<Check>? = null,
    ) {
        @Serializable
        data class Check(val prompt: String, val accepted: List<String>, val options: List<String>? = null)
    }
}

// MARK: - Regular Reading & Practice

@Serializable
data class RegularReadingLesson(
    val id: String,
    val step: String,
    val kind: String,
    val lines: List<Line>,
    val comprehension: List<ComprehensionQuestion>,
    val productionPrompt: String? = null,
) {
    @Serializable
    data class Line(val text: String, val reading: String)

    @Serializable
    data class ComprehensionQuestion(
        val prompt: String,
        val options: List<StarterReviewOption>,
        val selected: String? = null,
        val correct: Boolean? = null,
        val correctOption: String? = null,
    )
}

@Serializable
data class RegularReadingState(
    val phase: String,
    val lesson: RegularReadingLesson? = null,
    val summary: Summary? = null,
) {
    @Serializable
    data class Summary(
        val day: String,
        val comprehension: Comprehension,
        val introduced: List<String> = emptyList(),
        val verified: List<String> = emptyList(),
        val missedReviews: List<String> = emptyList(),
        val help: List<String> = emptyList(),
    ) {
        @Serializable
        data class Comprehension(val correct: Int, val answered: Int)
    }
}

@Serializable
data class RegularPracticeState(
    val production: Production? = null,
    val followup: Followup? = null,
) {
    @Serializable
    data class Production(
        val step: String,
        val hint: String? = null,
        val correct: Boolean? = null,
        val reference: Reference? = null,
        val explanation: String? = null,
    ) {
        @Serializable
        data class Reference(val text: String, val reading: String)
    }

    @Serializable
    data class Followup(val topic: String, val answer: String? = null)
}

// MARK: - Fixed Listening

@Serializable
data class FixedListeningCatalog(
    val eligible: Boolean,
    val materials: List<Material> = emptyList(),
    val preparation: List<Preparation>? = null,
) {
    @Serializable
    data class Material(
        val id: String,
        val title: String,
        val version: String,
        val audio: String,
        val playedAt: String? = null,
        val hasExercises: Boolean? = null,
    )

    @Serializable
    data class Preparation(
        val id: String,
        val form: String,
        val reading: String,
        val meaning: String,
        val usage: String,
        val prompt: String,
        val options: List<String>,
    )
}

@Serializable
data class FixedListeningReceiptResponse(val playedAt: String)

@Serializable
data class FixedListeningPreparationResult(val correct: Boolean, val state: FixedListeningCatalog)

@Serializable
data class FixedListeningTranscript(
    val text: String,
    val reading: String,
    val zh: String,
    val exercises: List<Exercise>? = null,
) {
    @Serializable
    data class Exercise(val prompt: String, val accepted: List<String>, val options: List<String>? = null)
}

@Serializable
data class ContentIssueResponse(val saved: Boolean = true)

@Serializable
data class ReplayRecordResponse(val recorded: Boolean = true)

// MARK: - N4 / N3 / N2 / N1 & Formal Review

enum class CourseLevel(
    val id: String,
    val title: String,
    val endpoint: String,
    val isTextOnly: Boolean,
    val isMixed: Boolean = false,
    val isAdvanced: Boolean = false,
) {
    N4("N4", "N4 课程", "/n4-study", false),
    N3("N3", "N3 文字课程", "/n3-study", true),
    N2("N2", "N2 文字课程", "/n2-study", true, isAdvanced = true),
    N1("N1", "N1 文字课程", "/n1-study", true, isAdvanced = true),
    REVIEW("review", "今日复习", "/formal-review", false, isMixed = true);

    val startingLevel: LearningStartingLevel?
        get() = when (this) {
            N4 -> LearningStartingLevel.N4
            N3 -> LearningStartingLevel.N3
            N2 -> LearningStartingLevel.N2
            N1 -> LearningStartingLevel.N1
            REVIEW -> null
        }
}

@Serializable
data class CourseStudyState(
    val phase: String,
    val day: String? = null,
    val due: Int = 0,
    val outstandingDue: Int? = null,
    val lowImportanceDue: Int? = null,
    val extraReviewAvailable: Boolean? = null,
    val newStudy: NewStudyQuota? = null,
    val modules: List<Module> = emptyList(),
    val session: Session? = null,
) {
    @Serializable
    data class NewStudyQuota(
        val remaining: Int,
        val nextLessonSize: Int,
        val timeAvailable: Boolean? = null,
        val continuing: Boolean? = null,
    )

    @Serializable
    data class Module(
        val id: String,
        val title: String,
        val elective: Boolean? = null,
        val lessons: List<LessonSummary> = emptyList(),
    )

    @Serializable
    data class LessonSummary(val id: String, val title: String, val status: String)

    @Serializable
    data class Session(
        val id: String,
        val mode: String,
        val lessonId: String? = null,
        val title: String,
        val cursor: Int,
        val total: Int,
        val step: CourseStudyStep,
    )
}

@Serializable
data class CourseExample(
    val text: String,
    val reading: String,
    val meaning: String,
    val audio: String? = null,
    val role: String? = null,
)

@Serializable
data class CourseCard(
    val kind: String,
    val id: String,
    val title: String,
    val reading: String? = null,
    val importance: String? = null,
    val zhTrap: String? = null,
    val explanation: String,
    val audio: String? = null,
    val examples: List<CourseExample> = emptyList(),
)

@Serializable
data class CourseAudioClip(
    val audio: String,
    val role: String? = null,
)

@Serializable
data class CourseQuestion(
    val id: String? = null,
    val kind: String,
    val prompt: String,
    val options: List<String>? = null,
    val audio: String? = null,
    val audioClips: List<CourseAudioClip>? = null,
    val level: String? = null,
    val hint: String? = null,
    val consonantHint: String? = null,
    val targetExpression: Boolean? = null,
    val inputFormat: String? = null,
)

@Serializable
data class CourseStudyFeedback(
    val correct: Boolean,
    val message: String,
    val accepted: List<String>? = null,
)

@Serializable
data class CourseStudyStep(
    val id: String,
    val kind: String,
    val card: CourseCard? = null,
    val canDeclareMastered: Boolean? = null,
    val startsPractice: Boolean? = null,
    val reviewPreview: Boolean? = null,
    val question: CourseQuestion? = null,
    val feedback: CourseStudyFeedback? = null,
) {
    fun advanceLabel(hasNextStep: Boolean): String {
        if (!hasNextStep) return "完成"
        return if (kind == "card" && startsPractice == true) "开始练习" else "继续"
    }
}

// MARK: - Content Issue Input & Location

data class ContentIssueInput(
    val submitted: String? = null,
    val draft: String? = null,
) {
    val hasContent: Boolean get() = submitted != null || draft != null

    companion object {
        const val MAX_LENGTH = 600
    }
}

sealed interface ContentIssueLocation {
    val resetKey: String

    data class Starter(val lessonId: String, val version: Int) : ContentIssueLocation {
        override val resetKey: String get() = "starter:$lessonId:$version"
    }

    data class Formal(val scope: String, val sessionId: String, val stepId: String) : ContentIssueLocation {
        override val resetKey: String get() = "formal:$scope:$sessionId:$stepId"
    }
}

// MARK: - Media Recommendations

@Serializable
data class MediaRecommendation(
    val id: String,
    val titleZh: String,
    val titleJa: String,
    val format: String,
    val medium: String,
    val tags: List<String> = emptyList(),
    val listeningDifficulty: String? = null,
    val description: String,
    val viewingStatus: String? = null,
    val douban: DoubanInfo? = null,
    val watchLinks: List<LinkItem>? = null,
    val sources: List<LinkItem>? = null,
) {
    @Serializable
    data class LinkItem(val label: String, val url: String)

    @Serializable
    data class DoubanInfo(val score: Double, val url: String, val checkedOn: String)

    val categoryLabel: String
        get() = when {
            format == "other" -> "其他"
            medium == "animation" -> if (format == "film") "动画电影" else "动漫"
            else -> if (format == "film") "电影" else "日剧"
        }

    val listeningDifficultyLabel: String?
        get() = when (listeningDifficulty) {
            "easy" -> "较易"
            "medium" -> "中等"
            "hard" -> "较难"
            else -> null
        }

    fun matches(category: String, selectedTags: Set<String>, difficulty: String): Boolean {
        val catOk = when (category) {
            "drama" -> format == "series" && medium == "live-action"
            "film" -> format == "film"
            "anime" -> format != "other" && medium == "animation"
            "other" -> format == "other"
            else -> true
        }
        val tagOk = selectedTags.all { it in tags }
        val diffOk = difficulty == "all" || listeningDifficulty == difficulty
        return catOk && tagOk && diffOk
    }
}
