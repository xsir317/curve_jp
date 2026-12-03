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
        XCTAssertEqual(RomajiConverter.preview("kan"), "かn") // trailing 'n' stays pending in IME preview
        XCTAssertEqual(RomajiConverter.preview("kan'"), "かん")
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
        XCTAssertEqual(try prodClient.resolveURL("/api/v1/kana").absoluteString, "https://curve.pbpacer.com/api/v1/kana")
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

    func testLocalServerEndToEndFlow() async throws {
        let client = CurveAPIClient(baseURLString: "http://127.0.0.1:3000")
        let healthy = (try? await client.checkHealth()) ?? false
        try XCTSkipUnless(healthy, "Local Curve server not running on 127.0.0.1:3000")

        // 1. Public kana chart
        let chart: KanaChart = try await client.get("/kana")
        XCTAssertFalse(chart.basic.isEmpty)
        XCTAssertEqual(chart.nasal.hiragana, "ん")

        // 2. Login demo account
        let session: SessionResponse = try await client.post("/session", body: [
            "action": "login",
            "username": "demo",
            "password": "curve123456",
        ])
        XCTAssertEqual(session.account?.username, "demo")
        XCTAssertNotNil(session.account?.profile)

        // 3. Fetch study & progress
        let study: KanaStudyState = try await client.get("/study")
        XCTAssertGreaterThan(study.progress.total, 0)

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
