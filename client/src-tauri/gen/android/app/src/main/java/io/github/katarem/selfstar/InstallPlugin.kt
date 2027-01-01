package io.github.katarem.selfstar

import android.app.Activity
import android.content.Intent
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Downloads a release APK and hands it to the system installer. The app's own signature lets the
 * new version replace the installed one, which is why every release must be signed with the same key.
 */
@TauriPlugin
class InstallPlugin(private val activity: Activity) : Plugin(activity) {

    @Command
    fun install(invoke: Invoke) {
        val args = invoke.getArgs()
        val url = args.getString("url", null)
        val fileName = args.getString("fileName", null)
        if (url == null || fileName == null || !url.startsWith(RELEASE_PREFIX) || !isApkName(fileName)) {
            invoke.reject("the update does not come from this project's releases")
            return
        }
        Thread {
            try {
                val apk = download(url, fileName)
                activity.runOnUiThread {
                    openInstaller(apk)
                    invoke.resolve()
                }
            } catch (error: Exception) {
                activity.runOnUiThread { invoke.reject(error.message ?: "the download failed") }
            }
        }.start()
    }

    private fun download(address: String, fileName: String): File {
        val directory = File(activity.cacheDir, "updates").apply { mkdirs() }
        val target = File(directory, fileName)
        val connection = URL(address).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                throw IllegalStateException("the download answered ${connection.responseCode}")
            }
            connection.inputStream.use { input -> target.outputStream().use { input.copyTo(it) } }
        } finally {
            connection.disconnect()
        }
        return target
    }

    private fun openInstaller(apk: File) {
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", apk)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, APK_MIME)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(intent)
    }

    private fun isApkName(name: String): Boolean =
        name.endsWith(".apk") && !name.contains('/') && !name.contains('\\') && name != ".apk"

    private companion object {
        const val RELEASE_PREFIX = "https://github.com/katarem/self-star/releases/download/"
        const val APK_MIME = "application/vnd.android.package-archive"
        const val TIMEOUT_MS = 30_000
    }
}
