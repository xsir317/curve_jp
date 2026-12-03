package com.curvejp.app.core

import android.content.Context
import android.content.SharedPreferences
import com.curvejp.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.serializer
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

enum class ServerEnvironment(val label: String, val presetUrl: String?) {
    PRODUCTION("线上正式", BuildConfig.PRODUCTION_BASE_URL),
    LOCAL("本地测试", BuildConfig.LOCAL_BASE_URL),
    CUSTOM("自定义", null);

    companion object {
        val productionUrl: String get() = BuildConfig.PRODUCTION_BASE_URL
        val localUrl: String get() = BuildConfig.LOCAL_BASE_URL
        val defaultUrl: String get() = BuildConfig.DEFAULT_BASE_URL

        fun detect(url: String): ServerEnvironment {
            val normalized = CurveAPIClient.normalizeBaseURL(url)
            return when (normalized) {
                productionUrl -> PRODUCTION
                localUrl, "http://127.0.0.1:3000", "http://localhost:3000" -> LOCAL
                else -> CUSTOM
            }
        }
    }
}

class CurveAPIException(
    val statusCode: Int?,
    override val message: String,
    val retryAfterSeconds: Int? = null,
) : Exception(message) {
    val isAuthRequired: Boolean get() = statusCode == 401
}

class PersistentCookieJar(private val prefs: SharedPreferences?) : CookieJar {
    private val store = ConcurrentHashMap<String, MutableList<Cookie>>()

    init {
        loadFromPrefs()
    }

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        val host = url.host
        val current = store.getOrPut(host) { mutableListOf() }
        synchronized(current) {
            val now = System.currentTimeMillis()
            for (cookie in cookies) {
                current.removeAll { it.name == cookie.name && it.path == cookie.path }
                if (cookie.expiresAt > now) {
                    current.add(cookie)
                }
            }
        }
        persistToPrefs()
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val host = url.host
        val current = store[host] ?: return emptyList()
        val now = System.currentTimeMillis()
        synchronized(current) {
            current.removeAll { it.expiresAt <= now }
            return current.filter { it.matches(url) }
        }
    }

    fun clear() {
        store.clear()
        prefs?.edit()?.remove(KEY_COOKIES)?.apply()
    }

    private fun loadFromPrefs() {
        val raw = prefs?.getString(KEY_COOKIES, null) ?: return
        val lines = raw.split("\n").filter { it.isNotBlank() }
        val now = System.currentTimeMillis()
        for (line in lines) {
            val parts = line.split("\t")
            if (parts.size >= 5) {
                val host = parts[0]
                val name = parts[1]
                val value = parts[2]
                val path = parts[3]
                val expiresAt = parts[4].toLongOrNull() ?: continue
                val secure = parts.getOrNull(5) == "1"
                if (expiresAt <= now) continue
                val builder = Cookie.Builder()
                    .name(name)
                    .value(value)
                    .domain(host)
                    .path(path)
                    .expiresAt(expiresAt)
                if (secure) builder.secure()
                store.getOrPut(host) { mutableListOf() }.add(builder.build())
            }
        }
    }

    private fun persistToPrefs() {
        val p = prefs ?: return
        val lines = mutableListOf<String>()
        val now = System.currentTimeMillis()
        for ((host, list) in store) {
            synchronized(list) {
                for (c in list) {
                    if (c.expiresAt > now) {
                        lines.add("$host\t${c.name}\t${c.value}\t${c.path}\t${c.expiresAt}\t${if (c.secure) "1" else "0"}")
                    }
                }
            }
        }
        p.edit().putString(KEY_COOKIES, lines.joinToString("\n")).apply()
    }

    companion object {
        private const val KEY_COOKIES = "curve_cookies_v1"
    }
}

class CurveAPIClient(
    context: Context? = null,
    initialBaseURL: String? = null,
) {
    private val prefs: SharedPreferences? = context?.getSharedPreferences("curve_prefs", Context.MODE_PRIVATE)
    val cookieJar = PersistentCookieJar(prefs)

    var baseURL: String = normalizeBaseURL(
        initialBaseURL ?: prefs?.getString(KEY_BASE_URL, null) ?: ServerEnvironment.defaultUrl,
    )
        private set

    val currentEnvironment: ServerEnvironment
        get() = ServerEnvironment.detect(baseURL)

    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        explicitNulls = false
    }

    private val smartProxySelector = object : ProxySelector() {
        override fun select(uri: URI?): List<Proxy> {
            val host = uri?.host?.lowercase().orEmpty()
            if (host == "127.0.0.1" || host == "localhost" || host == "10.0.2.2" || host == "::1") {
                return listOf(Proxy.NO_PROXY)
            }
            return runCatching { getDefault()?.select(uri) }.getOrNull().orEmpty().ifEmpty { listOf(Proxy.NO_PROXY) }
        }

        override fun connectFailed(uri: URI?, sa: SocketAddress?, ioe: IOException?) {
            runCatching { getDefault()?.connectFailed(uri, sa, ioe) }
        }
    }

    val httpClient: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .proxySelector(smartProxySelector)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    fun updateBaseURL(raw: String): String {
        val normalized = normalizeBaseURL(raw)
        baseURL = normalized
        prefs?.edit()?.putString(KEY_BASE_URL, normalized)?.apply()
        return normalized
    }

    fun resolveURL(pathOrURL: String): String {
        val cleaned = pathOrURL.trim()
        if (cleaned.startsWith("http://") || cleaned.startsWith("https://")) return cleaned
        val relative = if (cleaned.startsWith("/")) cleaned else "/$cleaned"
        return "$baseURL$relative"
    }

    suspend fun checkHealth(): Boolean = withContext(Dispatchers.IO) {
        val req = Request.Builder().url(resolveURL("/api/health")).get().build()
        try {
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@withContext false
                val body = resp.body?.string().orEmpty()
                runCatching { json.decodeFromString(HealthResponse.serializer(), body).status == "ok" }
                    .getOrDefault(false)
            }
        } catch (e: IOException) {
            throw CurveAPIException(null, "无法连接到服务（$baseURL），请检查网络或确认服务端已启动。")
        }
    }

    suspend inline fun <reified T> get(apiPath: String): T =
        getRaw(apiPath, json.serializersModule.serializer())

    suspend inline fun <reified T> post(apiPath: String, payload: JsonObject): T =
        postRaw(apiPath, payload, json.serializersModule.serializer())

    suspend fun <T> getRaw(apiPath: String, serializer: KSerializer<T>): T = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url(resolveURL("/api/v1$apiPath"))
            .header("Accept", "application/json")
            .get()
            .build()
        executeJSON(req, serializer)
    }

    suspend fun <T> postRaw(apiPath: String, payload: JsonElement, serializer: KSerializer<T>): T =
        withContext(Dispatchers.IO) {
            val bodyBytes = json.encodeToString(JsonElement.serializer(), payload)
            val req = Request.Builder()
                .url(resolveURL("/api/v1$apiPath"))
                .header("Accept", "application/json")
                .post(bodyBytes.toRequestBody(JSON_MEDIA_TYPE))
                .build()
            executeJSON(req, serializer)
        }

    suspend fun fetchAudioBytes(path: String): ByteArray = withContext(Dispatchers.IO) {
        val req = Request.Builder().url(resolveURL(path)).get().build()
        try {
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val text = resp.body?.string().orEmpty()
                    throw CurveAPIException(resp.code, parseErrorMessage(text, resp.code))
                }
                resp.body?.bytes() ?: throw CurveAPIException(resp.code, "音频数据为空。")
            }
        } catch (e: CurveAPIException) {
            throw e
        } catch (e: IOException) {
            throw CurveAPIException(null, "音频下载失败：${e.message ?: "网络异常"}")
        }
    }

    private fun <T> executeJSON(request: Request, serializer: KSerializer<T>): T {
        try {
            httpClient.newCall(request).execute().use { resp ->
                val text = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    val retryAfter = resp.header("Retry-After")?.toIntOrNull()
                    val msg = parseErrorMessage(text, resp.code)
                    val display = if (resp.code == 429 && retryAfter != null) {
                        "$msg（请等待约 $retryAfter 秒后重试）"
                    } else msg
                    throw CurveAPIException(resp.code, display, retryAfter)
                }
                return json.decodeFromString(serializer, text)
            }
        } catch (e: CurveAPIException) {
            throw e
        } catch (e: IOException) {
            throw CurveAPIException(null, "无法连接到服务（$baseURL），请检查网络或确认服务端已启动。")
        } catch (e: Exception) {
            throw CurveAPIException(null, "解析响应失败：${e.message ?: "格式异常"}")
        }
    }

    private fun parseErrorMessage(raw: String, status: Int): String {
        val parsed = runCatching { json.decodeFromString(APIErrorBody.serializer(), raw).error }.getOrNull()
        if (!parsed.isNullOrBlank()) return parsed
        return when (status) {
            400 -> "请检查填写的内容。"
            401 -> "请先登录。"
            403 -> "请求来源受限，请稍后重试。"
            404 -> "当前内容暂不可用。"
            409 -> "学习状态已更新，请刷新后继续。"
            429 -> "请求过于频繁，请稍后再试。"
            else -> "服务器暂时无法处理（HTTP $status），请稍后重试。"
        }
    }

    companion object {
        val PRODUCTION_URL: String get() = ServerEnvironment.productionUrl
        val DEFAULT_EMULATOR_URL: String get() = ServerEnvironment.localUrl
        private const val KEY_BASE_URL = "curve_server_base_url"
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        fun normalizeBaseURL(raw: String): String {
            var s = raw.trim()
            if (s.isEmpty()) return ServerEnvironment.defaultUrl
            if (!s.startsWith("http://") && !s.startsWith("https://")) {
                val lower = s.lowercase()
                val scheme = if (lower.startsWith("127.0.0.1") || lower.startsWith("localhost") || lower.startsWith("10.") || lower.startsWith("192.168.")) "http" else "https"
                s = "$scheme://$s"
            }
            return s.trimEnd('/')
        }
    }
}
