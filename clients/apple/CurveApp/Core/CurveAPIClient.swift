import Foundation

enum ServerEnvironment: String, CaseIterable, Identifiable {
    case production
    case local
    case custom

    var id: String { rawValue }

    var label: String {
        switch self {
        case .production: return "线上正式"
        case .local: return "本地测试"
        case .custom: return "自定义"
        }
    }

    static let productionURL = "https://curve.ku10.com"
    static let localURL = "http://127.0.0.1:3000"

    static var defaultEnvironment: ServerEnvironment {
        .production
    }

    static var defaultURL: String {
        productionURL
    }

    var presetURL: String? {
        switch self {
        case .production: return Self.productionURL
        case .local: return Self.localURL
        case .custom: return nil
        }
    }

    static func detect(for urlString: String) -> ServerEnvironment {
        let normalized = CurveAPIClient.normalizeBaseURL(urlString)
        if normalized == productionURL { return .production }
        if normalized == localURL || normalized == "http://localhost:3000" { return .local }
        return .custom
    }
}

enum CurveAPIError: LocalizedError {
    case invalidURL(String)
    case httpError(status: Int, message: String, retryAfter: Int?)
    case network(String)
    case decoding(String)

    var errorDescription: String? {
        switch self {
        case .invalidURL(let url):
            return "服务地址无效：\(url)"
        case .httpError(let status, let message, let retryAfter):
            if status == 429, let wait = retryAfter {
                return "\(message)（请等待约 \(wait) 秒后重试）"
            }
            return message
        case .network(let msg):
            return msg
        case .decoding(let msg):
            return "解析响应失败：\(msg)"
        }
    }

    var isAuthRequired: Bool {
        if case .httpError(let status, _, _) = self { return status == 401 }
        return false
    }

    var retryAfterSeconds: Int? {
        if case .httpError(let status, _, let retryAfter) = self, status == 429 {
            return max(1, retryAfter ?? 5)
        }
        return nil
    }

    var httpStatusCode: Int? {
        if case .httpError(let status, _, _) = self { return status }
        return nil
    }
}

/// Thread-safe HTTP client for Curve /api/v1 sharing a persistent cookie jar for both JSON & protected audio.
/// Supports switching seamlessly between Production (https://curve.ku10.com), Local (http://127.0.0.1:3000), and Custom hosts.
final class CurveAPIClient {
    static let productionBaseURL = ServerEnvironment.productionURL
    static let localBaseURL = ServerEnvironment.localURL
    static let defaultBaseURL = ServerEnvironment.defaultURL
    private static let baseURLKey = "curve.serverBaseURL"

    private(set) var baseURLString: String
    let cookieStorage: HTTPCookieStorage
    private let localSession: URLSession
    private let remoteSession: URLSession

    var currentEnvironment: ServerEnvironment {
        ServerEnvironment.detect(for: baseURLString)
    }

    init(baseURLString: String? = nil) {
        let stored = UserDefaults.standard.string(forKey: Self.baseURLKey)
        let initial = (baseURLString ?? stored ?? Self.defaultBaseURL).trimmingCharacters(in: .whitespacesAndNewlines)
        self.baseURLString = Self.normalizeBaseURL(initial.isEmpty ? Self.defaultBaseURL : initial)

        self.cookieStorage = HTTPCookieStorage.shared
        self.cookieStorage.cookieAcceptPolicy = .always

        // Remote session uses standard system network & proxy settings (for https://curve.ku10.com etc.)
        let remoteConfig = URLSessionConfiguration.default
        remoteConfig.httpCookieStorage = cookieStorage
        remoteConfig.httpShouldSetCookies = true
        remoteConfig.httpCookieAcceptPolicy = .always
        remoteConfig.timeoutIntervalForRequest = 15
        remoteConfig.timeoutIntervalForResource = 60
        self.remoteSession = URLSession(configuration: remoteConfig)

        // Local session bypasses system HTTP proxy so 127.0.0.1 / localhost connect directly
        let localConfig = URLSessionConfiguration.default
        localConfig.httpCookieStorage = cookieStorage
        localConfig.httpShouldSetCookies = true
        localConfig.httpCookieAcceptPolicy = .always
        localConfig.timeoutIntervalForRequest = 15
        localConfig.timeoutIntervalForResource = 60
        localConfig.connectionProxyDictionary = [:]
        self.localSession = URLSession(configuration: localConfig)
    }

    private func session(for url: URL) -> URLSession {
        let host = url.host?.lowercased() ?? ""
        if host == "127.0.0.1" || host == "localhost" || host == "::1" {
            return localSession
        }
        return remoteSession
    }

    static func normalizeBaseURL(_ raw: String) -> String {
        var trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return defaultBaseURL }
        if !trimmed.hasPrefix("http://") && !trimmed.hasPrefix("https://") {
            let lower = trimmed.lowercased()
            let scheme = (lower.hasPrefix("127.0.0.1") || lower.hasPrefix("localhost") || lower.hasPrefix("10.") || lower.hasPrefix("192.168.")) ? "http" : "https"
            trimmed = "\(scheme)://\(trimmed)"
        }
        while trimmed.hasSuffix("/") {
            trimmed.removeLast()
        }
        return trimmed
    }

    func updateBaseURL(_ raw: String) -> String {
        let normalized = Self.normalizeBaseURL(raw)
        self.baseURLString = normalized
        UserDefaults.standard.set(normalized, forKey: Self.baseURLKey)
        return normalized
    }

    func switchEnvironment(_ env: ServerEnvironment) -> String {
        if let preset = env.presetURL {
            return updateBaseURL(preset)
        }
        return baseURLString
    }

    func resolveURL(_ pathOrURL: String) throws -> URL {
        guard let base = URL(string: baseURLString + "/") else {
            throw CurveAPIError.invalidURL(baseURLString)
        }
        let cleaned = pathOrURL.trimmingCharacters(in: .whitespacesAndNewlines)
        if cleaned.hasPrefix("http://") || cleaned.hasPrefix("https://"), let direct = URL(string: cleaned) {
            return direct
        }
        let relative = cleaned.hasPrefix("/") ? cleaned : "/\(cleaned)"
        guard let resolved = URL(string: relative, relativeTo: base)?.absoluteURL else {
            throw CurveAPIError.invalidURL(relative)
        }
        return resolved
    }

    func checkHealth() async throws -> Bool {
        let url = try resolveURL("/api/health")
        let (data, response) = try await performDataRequest(URLRequest(url: url))
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            return false
        }
        let health = try? JSONDecoder().decode(HealthResponse.self, from: data)
        return health?.status == "ok"
    }

    func get<T: Decodable>(_ apiPath: String) async throws -> T {
        let url = try resolveURL("/api/v1\(apiPath)")
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return try await executeJSON(request)
    }

    func post<T: Decodable>(_ apiPath: String, body: [String: Any]) async throws -> T {
        let url = try resolveURL("/api/v1\(apiPath)")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let jsonData = try JSONSerialization.data(withJSONObject: body, options: [])
        request.httpBody = jsonData
        return try await executeJSON(request)
    }

    func fetchAudioData(from path: String) async throws -> Data {
        let url = try resolveURL(path)
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, response) = try await performDataRequest(request)
        guard let http = response as? HTTPURLResponse else {
            throw CurveAPIError.network("音频响应异常。")
        }
        guard (200...299).contains(http.statusCode) else {
            let msg = parseErrorMessage(data: data, status: http.statusCode)
            throw CurveAPIError.httpError(status: http.statusCode, message: msg, retryAfter: nil)
        }
        return data
    }

    private func executeJSON<T: Decodable>(_ request: URLRequest) async throws -> T {
        let (data, response) = try await performDataRequest(request)
        guard let http = response as? HTTPURLResponse else {
            throw CurveAPIError.network("未收到有效服务响应。")
        }
        guard (200...299).contains(http.statusCode) else {
            let retryAfter = http.value(forHTTPHeaderField: "Retry-After").flatMap(Int.init)
            let message = parseErrorMessage(data: data, status: http.statusCode)
            throw CurveAPIError.httpError(status: http.statusCode, message: message, retryAfter: retryAfter)
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw CurveAPIError.decoding(error.localizedDescription)
        }
    }

    private func performDataRequest(_ request: URLRequest) async throws -> (Data, URLResponse) {
        guard let url = request.url else {
            throw CurveAPIError.invalidURL(baseURLString)
        }
        do {
            return try await session(for: url).data(for: request)
        } catch let error as URLError {
            switch error.code {
            case .cannotConnectToHost, .cannotFindHost, .networkConnectionLost, .notConnectedToInternet:
                throw CurveAPIError.network("无法连接到服务（\(baseURLString)），请检查网络或确认服务端已启动。")
            case .timedOut:
                throw CurveAPIError.network("请求超时，请检查网络连接后重试。")
            case .cancelled:
                throw CancellationError()
            default:
                throw CurveAPIError.network("网络请求失败：\(error.localizedDescription)")
            }
        }
    }

    private func parseErrorMessage(data: Data, status: Int) -> String {
        if let err = try? JSONDecoder().decode(APIErrorBody.self, from: data), !err.error.isEmpty {
            return err.error
        }
        switch status {
        case 400: return "请检查填写的内容。"
        case 401: return "请先登录。"
        case 403: return "请求来源受限，请稍后重试。"
        case 404: return "当前内容暂不可用。"
        case 409: return "学习状态已更新，请刷新后继续。"
        case 429: return "请求过于频繁，请稍后再试。"
        default: return "服务器暂时无法处理（HTTP \(status)），请稍后重试。"
        }
    }
}
