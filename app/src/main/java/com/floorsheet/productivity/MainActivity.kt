package com.floorsheet.productivity

import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import java.io.ByteArrayInputStream
import java.io.IOException

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webview)

        val webSettings: WebSettings = webView.settings
        webSettings.javaScriptEnabled = true
        webSettings.domStorageEnabled = true
        webSettings.cacheMode = WebSettings.LOAD_DEFAULT
        webSettings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                // Keep links inside the WebView
                return false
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
    }
}