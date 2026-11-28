package anything.share

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.provider.OpenableColumns
import android.text.Html
import android.text.Spanned
import android.text.style.URLSpan
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import expo.modules.ReactActivityDelegateWrapper

class ShareActivity : ReactActivity() {
  private var shared = Bundle()

  companion object {
    private const val PAYLOAD = "app.anything.mobile.SHARE_PAYLOAD"
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    shared = try {
      if (intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE) {
        readShare(intent)
      } else {
        savedInstanceState?.getBundle(PAYLOAD) ?: Bundle()
      }
    } catch (_: Exception) {
      Bundle().apply { putString("inputError", "Couldn’t read what was shared.") }
    }
    // Keep Expo Router and the legacy share listener from handling this Activity's intent.
    intent = Intent().putExtra(PAYLOAD, shared)
    super.onCreate(null)
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putBundle(PAYLOAD, shared)
  }

  override fun onNewIntent(intent: Intent) {
    if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE) {
      super.onNewIntent(intent)
      return
    }
    setIntent(intent)
    recreate()
  }

  override fun getMainComponentName() = "AnythingShare"

  override fun createReactActivityDelegate(): ReactActivityDelegate = ReactActivityDelegateWrapper(
    this,
    BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
    object : DefaultReactActivityDelegate(this, mainComponentName) {
      override fun getLaunchOptions() = shared
    },
  )

  override fun invokeDefaultOnBackPressed() = finish()

  @Suppress("DEPRECATION")
  private fun readShare(source: Intent): Bundle {
    val streams = if (source.action == Intent.ACTION_SEND_MULTIPLE) {
      if (Build.VERSION.SDK_INT >= 33) source.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
      else source.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
    } else {
      listOfNotNull(
        if (Build.VERSION.SDK_INT >= 33) source.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else source.getParcelableExtra<Uri>(Intent.EXTRA_STREAM),
      )
    }
    val clipItems = source.clipData?.let { clip -> (0 until clip.itemCount).map(clip::getItemAt) }.orEmpty()
    val uris = streams + clipItems.mapNotNull { it.uri } + listOfNotNull(source.data)
    val files = uris.filter { it.scheme == "content" }.distinct()
    val clipText = clipItems.mapNotNull { item ->
      shareText(item.text, item.htmlText)
        ?: item.uri?.let(::webUrl)
    }.distinct().joinToString("\n")
    val text = shareText(source.getCharSequenceExtra(Intent.EXTRA_TEXT), source.getStringExtra(Intent.EXTRA_HTML_TEXT))
      ?: clipText.takeIf(String::isNotBlank)
      ?: uris.mapNotNull(::webUrl).distinct().joinToString("\n").takeIf(String::isNotBlank)
    val title = listOf(Intent.EXTRA_TITLE, Intent.EXTRA_SUBJECT).firstNotNullOfOrNull { key ->
      source.getCharSequenceExtra(key)?.toString()?.trim()?.takeIf(String::isNotBlank)
    }

    return Bundle().apply {
      if (files.size > 20 || (text?.length ?: 0) > 50_000) {
        putString("inputError", "Share up to 20 files or 50,000 characters at a time.")
      } else {
        putString("text", text)
        putString("title", title?.take(240))
        putParcelableArrayList("files", ArrayList(files.map { readFileInfo(it, source.type) }))
      }
    }
  }

  private fun webUrl(uri: Uri): String? = uri.toString().takeIf {
    (uri.scheme == "https" || uri.scheme == "http") && !uri.host.isNullOrBlank()
  }

  private fun shareText(value: CharSequence?, html: String?): String? {
    val plain = value?.toString()?.trim()?.takeIf(String::isNotBlank)
    if (plain?.contains(Regex("https?://", RegexOption.IGNORE_CASE)) == true) return plain

    val richText = html?.let { Html.fromHtml(it, Html.FROM_HTML_MODE_LEGACY) }
    val richLinks = listOfNotNull(value as? Spanned, richText).flatMap { text ->
      text.getSpans(0, text.length, URLSpan::class.java).mapNotNull { webUrl(Uri.parse(it.url)) }
    }.distinct()
    return richLinks.joinToString("\n").takeIf(String::isNotBlank)
      ?: plain ?: richText?.toString()?.trim()?.takeIf(String::isNotBlank)
  }

  private fun readFileInfo(uri: Uri, fallbackType: String?): Bundle {
    require(uri.scheme == "content")
    require(checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED)
    val file = Bundle().apply {
      putString("path", uri.toString())
      putString("mimeType", contentResolver.getType(uri) ?: fallbackType)
    }
    contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) {
        val nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        val sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE)
        if (nameColumn >= 0) file.putString("fileName", cursor.getString(nameColumn)?.take(240))
        if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) file.putDouble("size", cursor.getLong(sizeColumn).toDouble())
      }
    }
    return file
  }
}
