package expo.modules.anythinglaunch

import android.os.Bundle
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AnythingLaunchModule : Module() {
  private fun activeShareActivity() = appContext.currentActivity?.takeIf { activity ->
    activity.componentName.className == "${activity.packageName}.ShareActivity"
  }

  @Suppress("DEPRECATION")
  private fun sharePayload(): Map<String, Any?>? {
    val payload = activeShareActivity()?.intent?.getBundleExtra("app.anything.mobile.SHARE_PAYLOAD") ?: return null
    return mapOf(
      "text" to payload.getString("text"),
      "title" to payload.getString("title"),
      "inputError" to payload.getString("inputError"),
      "files" to payload.getParcelableArrayList<Bundle>("files").orEmpty().map { file ->
        mapOf(
          "path" to file.getString("path"),
          "fileName" to file.getString("fileName"),
          "mimeType" to file.getString("mimeType"),
          "size" to file.getDouble("size").takeIf { file.containsKey("size") },
        )
      },
    )
  }

  override fun definition() = ModuleDefinition {
    Name("AnythingLaunch")
    Function("isShareActivity") { activeShareActivity() != null }
    Function("getSharePayload") { sharePayload() }
    AsyncFunction("hide") { reducedMotion: Boolean, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve()
      } else {
        activity.runOnUiThread {
          AnythingLaunch.hide(activity, reducedMotion) { promise.resolve() }
        }
      }
    }
  }
}
