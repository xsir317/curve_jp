import XCTest
@testable import Curve

final class CurveCoreTests: XCTestCase {
    func testRomajiToHiraganaPreview() {
        XCTAssertEqual(RomajiConverter.preview("a"), "あ")
        XCTAssertEqual(RomajiConverter.preview("ka"), "か")
        XCTAssertEqual(RomajiConverter.preview("sakana"), "さかな")
        XCTAssertEqual(RomajiConverter.preview("kitte"), "きって")
        XCTAssertEqual(RomajiConverter.preview("xa"), "ぁ")
        XCTAssertEqual(RomajiConverter.preview("xya"), "ゃ")
        XCTAssertEqual(RomajiConverter.preview("xtu"), "っ")
        XCTAssertEqual(RomajiConverter.preview("ltu"), "っ")
        XCTAssertEqual(RomajiConverter.preview("konnichiwa"), "こんにちわ")
        XCTAssertEqual(RomajiConverter.preview("annai"), "あんない")
        XCTAssertEqual(RomajiConverter.preview("nin"), "にん")
        XCTAssertEqual(RomajiConverter.preview("ninn"), "にん")
        XCTAssertEqual(RomajiConverter.preview("nina"), "にな")
        XCTAssertEqual(RomajiConverter.preview("kan"), "かん")
        XCTAssertEqual(RomajiConverter.preview("kan'"), "かん")
        XCTAssertEqual(RomajiConverter.preview("nin", script: .katakana), "ニン")
        XCTAssertEqual(KanaTypingHelper.inputKey(for: "を"), "wo")
        XCTAssertEqual(KanaTypingHelper.inputKey(for: "ぢ"), "di")
        XCTAssertNil(KanaTypingHelper.inputKey(for: "あ"))
    }

    func testRomajiToKatakanaPreview() {
        XCTAssertEqual(RomajiConverter.preview("su-pa-", script: .katakana), "スーパー")
        XCTAssertEqual(RomajiConverter.preview("ko-hi-", script: .katakana), "コーヒー")
        XCTAssertEqual(RomajiConverter.preview("beddo", script: .katakana), "ベッド")
        XCTAssertEqual(RomajiConverter.preview("xya", script: .katakana), "ャ")
    }

    func testAnswerDiffHighlightsMiddleMismatch() {
        let diff = AnswerDiffSegment.compute(value: "さかな", comparedWith: "さかた")
        XCTAssertEqual(diff.prefix, "さか")
        XCTAssertEqual(diff.difference, "な")
        XCTAssertEqual(diff.suffix, "")

        let identical = AnswerDiffSegment.compute(value: "あかい", comparedWith: "あかい")
        XCTAssertEqual(identical.difference, "")
    }

    func testResolveRelativeAndAbsoluteAudioURLs() throws {
        let localClient = CurveAPIClient(baseURLString: ServerEnvironment.localURL + "/")
        XCTAssertEqual(localClient.currentEnvironment, .local)
        XCTAssertEqual(try localClient.resolveURL("/audio/kana/a.mp3").absoluteString, "http://127.0.0.1:3000/audio/kana/a.mp3")
        XCTAssertEqual(try localClient.resolveURL("audio/n5/sample.mp3").absoluteString, "http://127.0.0.1:3000/audio/n5/sample.mp3")
        XCTAssertEqual(try localClient.resolveURL("/api/study/audio/q1?script=katakana").absoluteString, "http://127.0.0.1:3000/api/study/audio/q1?script=katakana")

        let prodClient = CurveAPIClient(baseURLString: ServerEnvironment.productionURL)
        XCTAssertEqual(prodClient.currentEnvironment, .production)
        XCTAssertEqual(try prodClient.resolveURL("/api/v1/kana").absoluteString, "https://curve.ku10.com/api/v1/kana")
    }

    func testDecodeKanaStudyStateJSON() throws {
        let json = """
        {
          "day": "2026-12-03",
          "starterEnabled": true,
          "katakanaEligible": false,
          "n5StudyEnabled": false,
          "regularMaterialEnabled": false,
          "due": 2,
          "newItems": 5,
          "dailyCompleted": false,
          "exitResult": null,
          "lesson": null,
          "progress": {
            "recognition": 10,
            "listening": 8,
            "recognitionVerified": 10,
            "listeningVerified": 8,
            "total": 71,
            "nextDue": null,
            "reviewed": 12,
            "learned": 10,
            "levelReady": false,
            "exitPassed": false,
            "kanaGraduated": false
          }
        }
        """.data(using: .utf8)!
        let decoded = try JSONDecoder().decode(KanaStudyState.self, from: json)
        XCTAssertEqual(decoded.due, 2)
        XCTAssertEqual(decoded.progress.total, 71)
        XCTAssertTrue(decoded.starterEnabled)
    }

    func testDecodeN4AndN3CourseStudyStateJSON() throws {
        let json = """
        {
          "phase": "active",
          "modules": [
            {
              "id": "n3-m01",
              "title": "第 1 单元",
              "lessons": [
                { "id": "n3-l01", "title": "基础句型", "status": "active" }
              ]
            }
          ],
          "due": 3,
          "newStudy": { "remaining": 20, "nextLessonSize": 8 },
          "session": {
            "id": "11111111-1111-1111-1111-111111111111",
            "mode": "lesson",
            "lessonId": "n3-l01",
            "title": "基础句型",
            "cursor": 0,
            "total": 4,
            "step": {
              "id": "22222222-2222-2222-2222-222222222222",
              "kind": "card",
              "card": {
                "id": "c1",
                "kind": "vocabulary",
                "title": "勉強",
                "reading": "べんきょう",
                "explanation": "学习",
                "importance": "high",
                "zhTrap": "不是中文的勉强",
                "examples": []
              }
            }
          }
        }
        """.data(using: .utf8)!
        let decoded = try JSONDecoder().decode(CourseStudyState.self, from: json)
        XCTAssertEqual(decoded.phase, "active")
        XCTAssertEqual(decoded.due, 3)
        XCTAssertEqual(decoded.newStudy?.remaining, 20)
        XCTAssertEqual(decoded.session?.step.card?.importance, "high")
        XCTAssertEqual(decoded.session?.step.card?.zhTrap, "不是中文的勉强")
    }

    func testDecodeN2N1ElectivesFormalReviewAndStartingLevel() throws {
        // 1. Starting level ordering & formalStartingLevel precedence
        let profJSON = """
        {
          "goals": ["jlpt"],
          "minutes": 20,
          "domains": [],
          "showLearningActivity": false,
          "includeAdvancedElectives": true,
          "startingLevel": "N4",
          "formalStartingLevel": "N1"
        }
        """.data(using: .utf8)!
        let profile = try JSONDecoder().decode(Profile.self, from: profJSON)
        XCTAssertEqual(profile.effectiveStartingLevel, .N1)
        XCTAssertEqual(profile.includeAdvancedElectives, true)
        XCTAssertTrue(LearningStartingLevel.startsAtOrAbove(.N1, .N4))
        XCTAssertTrue(LearningStartingLevel.startsAtOrAbove(.N3, .N3))
        XCTAssertFalse(LearningStartingLevel.startsAtOrAbove(.N5, .N4))

        // 2. Formal review with outstandingDue, lowImportanceDue, extraReviewAvailable, letter-order question
        let reviewJSON = """
        {
          "phase": "active",
          "modules": [
            {
              "id": "n2-elective",
              "title": "选修词汇",
              "elective": true,
              "lessons": [{ "id": "n2-el-1", "title": "选修第 1 课（选修）", "status": "ready" }]
            }
          ],
          "due": 5,
          "outstandingDue": 12,
          "lowImportanceDue": 3,
          "extraReviewAvailable": true,
          "newStudy": { "remaining": 10, "nextLessonSize": 0, "timeAvailable": false, "continuing": true },
          "session": {
            "id": "s-review-1",
            "mode": "review",
            "title": "今日复习",
            "cursor": 1,
            "total": 5,
            "step": {
              "id": "st-2",
              "kind": "question",
              "question": {
                "id": "q-1",
                "kind": "text",
                "level": "N2",
                "hint": "按顺序输入四个字母",
                "inputFormat": "letter-order",
                "prompt": "请排序：A / B / C / D"
              }
            }
          }
        }
        """.data(using: .utf8)!
        let reviewState = try JSONDecoder().decode(CourseStudyState.self, from: reviewJSON)
        XCTAssertEqual(reviewState.outstandingDue, 12)
        XCTAssertEqual(reviewState.lowImportanceDue, 3)
        XCTAssertEqual(reviewState.extraReviewAvailable, true)
        XCTAssertEqual(reviewState.modules.first?.elective, true)
        XCTAssertEqual(reviewState.newStudy?.timeAvailable, false)
        XCTAssertEqual(reviewState.newStudy?.continuing, true)
        XCTAssertEqual(reviewState.session?.step.question?.level, "N2")
        XCTAssertEqual(reviewState.session?.step.question?.inputFormat, "letter-order")

        // 3. ContentIssueInput serialization & Media recommendations bundle
        let issueInput = ContentIssueInput(submitted: "", draft: "てすと")
        let dict = issueInput.toDictionary()
        XCTAssertEqual(dict?["submitted"] as? String, "")
        XCTAssertEqual(dict?["draft"] as? String, "てすと")

        let works = MediaRecommendationsLoader.loadBundled()
        XCTAssertGreaterThanOrEqual(works.count, 50)
        XCTAssertTrue(works.allSatisfy { !$0.titleZh.isEmpty })
        XCTAssertTrue(works.contains(where: { $0.id == "sandwichman" }))
    }

    func testNasalBoundaryGuidanceAndFeedback() {
        XCTAssertEqual(RomajiConverter.preview("man’ichi"), "まんいち")
        XCTAssertEqual(RomajiConverter.preview("man‘ichi"), "まんいち")
        XCTAssertEqual(RomajiConverter.preview("man＇ichi"), "まんいち")
        XCTAssertEqual(NasalBoundaryHelper.nasalGuide("manichi"), "n'i")
        XCTAssertEqual(NasalBoundaryHelper.nasalGuide("kinyou"), "n'yo")
        XCTAssertEqual(NasalBoundaryHelper.nasalGuide("man'ichi"), nil)
        XCTAssertEqual(NasalBoundaryHelper.nasalGuideMessage("manichi"), "要输入「んい」，可写 n'i。")

        XCTAssertEqual(NasalBoundaryHelper.nasalSpelling(raw: "manichi", expected: "まんいち"), "man'ichi")
        XCTAssertEqual(NasalBoundaryHelper.nasalSpelling(raw: "mannichi", expected: "まんいち"), "man'ichi")
        XCTAssertNil(NasalBoundaryHelper.nasalSpelling(raw: "annai", expected: "あんない"))

        let note = NasalBoundaryHelper.nasalFeedback(raw: "manichi", readings: ["まんいち"], feedback: "答对了。")
        XCTAssertTrue(note.contains("本题按「まんいち」判对"))
        XCTAssertTrue(note.contains("man'ichi"))
        XCTAssertFalse(note.contains("答对了"))
    }

    func testForegroundStudyClockAndQuestionPromptParser() {
        var now: Double = 1000
        let clock = ForegroundStudyClock(nowMs: { now })
        XCTAssertEqual(clock.elapsedMs(), 0)
        clock.setActive(true)
        now = 2500
        XCTAssertEqual(clock.elapsedMs(), 1500)
        clock.setActive(false)
        now = 10000
        XCTAssertEqual(clock.elapsedMs(), 1500)
        clock.setActive(true)
        now = 11200
        XCTAssertEqual(clock.elapsedMs(), 2700)
        clock.reset(active: false)
        XCTAssertEqual(clock.elapsedMs(), 0)

        let kanjiPrompt = QuestionPromptParser.parse("「案内」中的「案」读什么？")
        XCTAssertEqual(kanjiPrompt.hero, "案内")
        XCTAssertEqual(kanjiPrompt.focusChar, "案")
        XCTAssertEqual(kanjiPrompt.instruction, "只填写「案」在本词中的假名读音")

        let ctxPrompt = QuestionPromptParser.parse("「万一に備える」中这一词怎么读？请写出「万一」的假名。")
        XCTAssertEqual(ctxPrompt.hero, "万一に備える")
        XCTAssertEqual(ctxPrompt.heroKind, .sentence)
        XCTAssertEqual(ctxPrompt.focusChar, "万一")

        XCTAssertTrue(LearningStartingLevel.isSupplementalLevel(.N2, .N5))
        XCTAssertTrue(LearningStartingLevel.isSupplementalLevel(.N2, .N3))
        XCTAssertFalse(LearningStartingLevel.isSupplementalLevel(.N2, .N2))
        XCTAssertFalse(LearningStartingLevel.isSupplementalLevel(.N4, .N3))
    }

    func testDecode20261219Schemas() throws {
        // 1. formalToday + reviewPreview
        let studyJSON = """
        {
          "day": "2026-12-19",
          "starterEnabled": true,
          "katakanaEligible": true,
          "n5StudyEnabled": true,
          "n4StudyEnabled": true,
          "formalToday": {
            "review": { "available": 6, "outstanding": 10, "sharedInProgress": true, "extraAvailable": true },
            "newStudyAvailable": true,
            "lessonInProgress": true
          },
          "due": 0,
          "newItems": 0,
          "dailyCompleted": true,
          "lesson": {
            "id": "l1",
            "mode": "daily",
            "position": 1,
            "total": 4,
            "question": { "id": "q1", "kind": "learn", "reviewPreview": true, "prompt": "あ", "reading": "a" }
          },
          "progress": {
            "recognition": 71, "listening": 71, "recognitionVerified": 71, "listeningVerified": 71,
            "total": 71, "nextDue": null, "reviewed": 71, "learned": 71,
            "levelReady": true, "exitPassed": true, "kanaGraduated": true
          }
        }
        """.data(using: .utf8)!
        let study = try JSONDecoder().decode(KanaStudyState.self, from: studyJSON)
        XCTAssertEqual(study.formalToday?.review.available, 6)
        XCTAssertEqual(study.formalToday?.review.sharedInProgress, true)
        XCTAssertEqual(study.lesson?.question?.reviewPreview, true)

        // 2. StarterReview preview & consonantHint
        let srJSON = """
        {
          "due": 4,
          "nextDue": null,
          "session": {
            "id": "sr-1",
            "position": 1,
            "total": 4,
            "preview": {
              "id": "11111111-1111-1111-1111-111111111111",
              "cards": [
                { "text": "あそこ", "reading": "あそこ", "meaning": "那里", "audio": "/audio/s1.mp3" }
              ]
            },
            "question": {
              "id": "q-prod",
              "kind": "produce",
              "prompt": "那里",
              "consonantHint": "ask"
            }
          }
        }
        """.data(using: .utf8)!
        let sr = try JSONDecoder().decode(StarterReviewState.self, from: srJSON)
        XCTAssertEqual(sr.session?.preview?.cards.first?.text, "あそこ")
        XCTAssertEqual(sr.session?.question?.consonantHint, "ask")

        // 3. Starter substitution sourceSentence + reveal
        let stepJSON = """
        {
          "kind": "substitution",
          "zh": "这是书。",
          "incorrect": true,
          "sourceSentence": { "text": "これは本です。", "reading": "これはほんです。" }
        }
        """.data(using: .utf8)!
        let subStep = try JSONDecoder().decode(StarterStep.self, from: stepJSON)
        XCTAssertEqual(subStep.sourceSentence?.text, "これは本です。")

        let resJSON = """
        {
          "kind": "substitution-result",
          "revealed": true,
          "text": "これは本です。",
          "reading": "これはほんです。",
          "zh": "这是书。",
          "audio": "/audio/sub.mp3"
        }
        """.data(using: .utf8)!
        let subRes = try JSONDecoder().decode(StarterStep.self, from: resJSON)
        XCTAssertEqual(subRes.revealed, true)
    }

    func testLocalServerEndToEndFlow() async throws {
        let client = CurveAPIClient(baseURLString: "http://127.0.0.1:3000")
        let healthy = (try? await client.checkHealth()) ?? false
        try XCTSkipUnless(healthy, "Local Curve server not running on 127.0.0.1:3000")

        // 1. Public kana chart (including homophonic inputKey metadata)
        let chart: KanaChart = try await client.get("/kana")
        XCTAssertFalse(chart.basic.isEmpty)
        XCTAssertEqual(chart.nasal.hiragana, "ん")
        let allCells = (chart.basic + chart.marked).flatMap { $0.cells.compactMap { $0 } }
        XCTAssertEqual(allCells.first(where: { $0.hiragana == "ぢ" })?.inputKey, "di")
        XCTAssertEqual(allCells.first(where: { $0.hiragana == "を" })?.inputKey, "wo")

        // 2. Login demo account
        let session: SessionResponse = try await client.post("/session", body: [
            "action": "login",
            "username": "demo",
            "password": "curve123456",
        ])
        XCTAssertEqual(session.account?.username, "demo")
        XCTAssertNotNil(session.account?.profile)

        // 3. Fetch study, progress & N4 course state
        let study: KanaStudyState = try await client.get("/study")
        XCTAssertGreaterThan(study.progress.total, 0)
        XCTAssertNotNil(study.kanaBudget)

        let n4: CourseStudyState = try await client.get("/n4-study")
        XCTAssertFalse(n4.phase.isEmpty)

        let overview: LearningOverview = try await client.get("/progress")
        XCTAssertGreaterThan(overview.phases.kana.total, 0)

        // 4. Start daily lesson and fetch protected question audio with shared cookie
        let started: KanaStudyResult = try await client.post("/study", body: ["action": "start", "mode": "daily"])
        let question = try XCTUnwrap(started.state.lesson?.question)
        if let audioPath = question.audio {
            let audioBytes = try await client.fetchAudioData(from: audioPath)
            XCTAssertGreaterThan(audioBytes.count, 100)
        }
    }
}
