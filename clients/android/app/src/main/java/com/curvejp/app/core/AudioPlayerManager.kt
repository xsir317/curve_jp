package com.curvejp.app.core

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

class AudioPlayerManager(
    private val context: Context,
    private val apiClient: CurveAPIClient,
) {
    var activeKey by mutableStateOf<String?>(null)
        private set
    var playingMode by mutableStateOf<String?>(null) // "normal" | "slow" | null
        private set
    var isPlaying by mutableStateOf(false)
        private set
    var isLoading by mutableStateOf(false)
        private set
    var errorMessage by mutableStateOf<String?>(null)
        private set

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var fetchJob: Job? = null
    private var mediaPlayer: MediaPlayer? = null
    private var queue: List<String> = emptyList()
    private var currentIndex: Int = 0
    private var currentRate: Float = 1.0f
    private var onCompleteCallback: (() -> Unit)? = null
    private var generation: Int = 0

    fun play(url: String, rate: Float = 1.0f, key: String? = null, toggle: Boolean = false, onComplete: (() -> Unit)? = null) {
        playSequence(listOf(url), rate, key ?: url, toggle, onComplete)
    }

    fun playSequence(
        urls: List<String>,
        rate: Float = 1.0f,
        key: String? = null,
        toggle: Boolean = false,
        onComplete: (() -> Unit)? = null,
    ) {
        if (urls.isEmpty()) return
        val resolvedKey = key ?: urls.joinToString("|")
        val mode = if (rate < 1.0f) "slow" else "normal"
        if (toggle && activeKey == resolvedKey && (isPlaying || isLoading) && playingMode == mode) {
            stop()
            return
        }
        stop()
        generation++
        val gen = generation
        queue = urls
        currentIndex = 0
        currentRate = rate
        activeKey = resolvedKey
        playingMode = mode
        onCompleteCallback = onComplete
        errorMessage = null
        isLoading = true
        playIndex(0, gen)
    }

    fun stop() {
        generation++
        fetchJob?.cancel()
        fetchJob = null
        runCatching {
            mediaPlayer?.stop()
            mediaPlayer?.release()
        }
        mediaPlayer = null
        queue = emptyList()
        currentIndex = 0
        onCompleteCallback = null
        activeKey = null
        playingMode = null
        isPlaying = false
        isLoading = false
        errorMessage = null
    }

    private fun playIndex(index: Int, gen: Int) {
        if (gen != generation || index >= queue.size) return
        val path = queue[index]
        isLoading = true
        errorMessage = null

        fetchJob = scope.launch {
            try {
                val tempFile = withContext(Dispatchers.IO) {
                    val bytes = apiClient.fetchAudioBytes(path)
                    val file = File(context.cacheDir, "curve_audio_${gen}_$index.mp3")
                    file.writeBytes(bytes)
                    file
                }
                if (gen != generation) return@launch

                runCatching { mediaPlayer?.release() }
                val mp = MediaPlayer().apply {
                    setAudioAttributes(
                        AudioAttributes.Builder()
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .build(),
                    )
                    setDataSource(tempFile.absolutePath)
                    prepare()
                    runCatching {
                        playbackParams = playbackParams.setSpeed(currentRate)
                    }
                    setOnCompletionListener {
                        tempFile.delete()
                        if (gen != generation) return@setOnCompletionListener
                        if (currentIndex + 1 < queue.size) {
                            currentIndex++
                            playIndex(currentIndex, gen)
                        } else {
                            val cb = onCompleteCallback
                            this@AudioPlayerManager.isPlaying = false
                            this@AudioPlayerManager.isLoading = false
                            activeKey = null
                            playingMode = null
                            onCompleteCallback = null
                            runCatching { release() }
                            mediaPlayer = null
                            cb?.invoke()
                        }
                    }
                    setOnErrorListener { _, _, _ ->
                        tempFile.delete()
                        if (gen == generation) {
                            this@AudioPlayerManager.isPlaying = false
                            this@AudioPlayerManager.isLoading = false
                            activeKey = null
                            playingMode = null
                            errorMessage = "音频播放失败，请重试。"
                        }
                        true
                    }
                }
                mediaPlayer = mp
                isLoading = false
                isPlaying = true
                mp.start()
            } catch (e: Exception) {
                if (gen == generation) {
                    isLoading = false
                    isPlaying = false
                    activeKey = null
                    playingMode = null
                    errorMessage = "这段音频暂时无法播放，请重试。"
                }
            }
        }
    }
}
