package com.floorsheet.productivity

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null

    private val authResolutionLauncher = registerForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult()
    ) { result ->
        if (result.resultCode != RESULT_OK || result.data == null) {
            rejectNativeGoogleToken("Google sign-in was cancelled")
            return@registerForActivityResult
        }
        try {
            val authResult = Identity.getAuthorizationClient(this)
                .getAuthorizationResultFromIntent(result.data)
            val token = authResult.accessToken
            if (token.isNullOrBlank()) {
                rejectNativeGoogleToken("Google sign-in returned an empty token")
            } else {
                resolveNativeGoogleToken(token)
            }
        } catch (err: Exception) {
            rejectNativeGoogleToken(err.message ?: "Google sign-in failed")
        }
    }

    private val locationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        val origin = pendingGeoOrigin
        val callback = pendingGeoCallback
        pendingGeoOrigin = null
        pendingGeoCallback = null
        if (origin != null && callback != null) {
            callback.invoke(origin, granted, false)
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* Scheduled alarms will post when permission is granted */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        PrayerReminderScheduler.ensureChannel(this)

        webView = findViewById(R.id.webview)

        val webSettings: WebSettings = webView.settings
        webSettings.javaScriptEnabled = true
        webSettings.domStorageEnabled = true
        webSettings.setGeolocationEnabled(true)
        webSettings.cacheMode = WebSettings.LOAD_DEFAULT
        webSettings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW

        webView.addJavascriptInterface(FlowSheetNativeBridge(), "FlowSheetNative")

        webView.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String,
                callback: GeolocationPermissions.Callback
            ) {
                val hasFine = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_FINE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED
                val hasCoarse = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED

                if (hasFine || hasCoarse) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeoOrigin = origin
                    pendingGeoCallback = callback
                    locationPermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url
                if (url.scheme == "https" && url.host == ASSET_HOST) {
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    true
                } catch (_: ActivityNotFoundException) {
                    true
                }
            }

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url
                if (url.scheme != "https" || url.host != ASSET_HOST) {
                    return null
                }
                return serveAsset(url.path.orEmpty())
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        webView.loadUrl("https://$ASSET_HOST$ASSET_PREFIX/www/index.html")
    }

    private fun startNativeGoogleAuth() {
        val request = AuthorizationRequest.builder()
            .setRequestedScopes(
                listOf(
                    Scope(DRIVE_FILE_SCOPE),
                    Scope("email")
                )
            )
            .build()

        Identity.getAuthorizationClient(this)
            .authorize(request)
            .addOnSuccessListener { result ->
                if (result.hasResolution()) {
                    val pendingIntent = result.pendingIntent
                    if (pendingIntent == null) {
                        rejectNativeGoogleToken("Google sign-in could not open consent screen")
                        return@addOnSuccessListener
                    }
                    try {
                        authResolutionLauncher.launch(
                            IntentSenderRequest.Builder(pendingIntent.intentSender).build()
                        )
                    } catch (err: Exception) {
                        rejectNativeGoogleToken(err.message ?: "Could not launch Google sign-in")
                    }
                } else {
                    val token = result.accessToken
                    if (token.isNullOrBlank()) {
                        rejectNativeGoogleToken("Google sign-in returned an empty token")
                    } else {
                        resolveNativeGoogleToken(token)
                    }
                }
            }
            .addOnFailureListener { err ->
                rejectNativeGoogleToken(err.message ?: "Google sign-in failed")
            }
    }

    private fun resolveNativeGoogleToken(token: String) {
        val quoted = JSONObject.quote(token)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__resolveNativeGoogleToken && window.__resolveNativeGoogleToken($quoted, 3500);",
                null
            )
        }
    }

    private fun rejectNativeGoogleToken(message: String) {
        val quoted = JSONObject.quote(message)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__rejectNativeGoogleToken && window.__rejectNativeGoogleToken($quoted);",
                null
            )
        }
    }

    inner class FlowSheetNativeBridge {
        @JavascriptInterface
        fun isNativeAndroid(): Boolean = true

        @JavascriptInterface
        fun requestGoogleToken() {
            runOnUiThread { startNativeGoogleAuth() }
        }

        @JavascriptInterface
        fun clearGoogleToken(token: String) {
            if (token.isBlank()) return
            Thread {
                try {
                    val encoded = URLEncoder.encode(token, "UTF-8")
                    val conn = URL("https://oauth2.googleapis.com/revoke?token=$encoded")
                        .openConnection() as HttpURLConnection
                    conn.requestMethod = "POST"
                    conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                    conn.connectTimeout = 5000
                    conn.readTimeout = 5000
                    conn.responseCode
                    conn.disconnect()
                } catch (_: Exception) {
                    // Safe to ignore when offline or token is already expired
                }
            }.start()
        }

        @JavascriptInterface
        fun schedulePrayerReminders(jsonPayload: String) {
            runOnUiThread {
                if (
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    jsonPayload.isNotBlank() &&
                    jsonPayload.trim() != "[]" &&
                    ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.POST_NOTIFICATIONS
                    ) != PackageManager.PERMISSION_GRANTED
                ) {
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
                PrayerReminderScheduler.scheduleReminders(this@MainActivity, jsonPayload)
            }
        }
    }

    /** Serves bundled web assets over a synthetic HTTPS origin so ES modules work cleanly. */
    private fun serveAsset(rawPath: String): WebResourceResponse {
        if (!rawPath.startsWith("$ASSET_PREFIX/")) {
            return notFoundResponse()
        }
        val relativePath = rawPath.removePrefix("$ASSET_PREFIX/")
        if (relativePath.isEmpty() || relativePath.split('/').any { it == ".." || it == "." }) {
            return notFoundResponse()
        }
        return try {
            val stream = assets.open(relativePath)
            val mimeType = mimeTypeFor(relativePath)
            val encoding = if (isTextMime(mimeType)) "utf-8" else null
            WebResourceResponse(mimeType, encoding, stream)
        } catch (_: IOException) {
            notFoundResponse()
        }
    }

    private fun notFoundResponse(): WebResourceResponse =
        WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            emptyMap(),
            ByteArrayInputStream(ByteArray(0))
        )

    private fun mimeTypeFor(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
        "html", "htm" -> "text/html"
        "js", "mjs" -> "application/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "webmanifest" -> "application/manifest+json"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"
        else -> "application/octet-stream"
    }

    private fun isTextMime(mimeType: String): Boolean =
        mimeType.startsWith("text/") ||
            mimeType == "application/javascript" ||
            mimeType == "application/json" ||
            mimeType == "application/manifest+json" ||
            mimeType == "image/svg+xml"

    private companion object {
        const val ASSET_HOST = "appassets.androidplatform.net"
        const val ASSET_PREFIX = "/assets"
        const val DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file"
    }
}
