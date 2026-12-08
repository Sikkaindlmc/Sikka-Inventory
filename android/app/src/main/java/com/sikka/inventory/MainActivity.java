package com.sikka.inventory;

import android.os.Bundle;
import android.util.Log;
import android.content.pm.ApplicationInfo;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.os.Message;
import org.json.JSONException;
import org.json.JSONObject;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "SikkaInventory";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SikkaDownloadsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        WebView.setWebContentsDebuggingEnabled(
            (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0
        );

        WebView webView = getBridge().getWebView();
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        webView.getSettings().setSupportMultipleWindows(false);
        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                Log.w(TAG, "Blocked a request to open a second WebView window.");
                return false;
            }
        });
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
            JSONObject detail = new JSONObject();
            try {
                detail.put("url", url);
                detail.put("fileName", fileName);
                detail.put("mimeType", mimeType == null ? "application/octet-stream" : mimeType);
                detail.put("contentLength", contentLength);
                webView.post(() -> webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('sikka-native-download',{detail:" + detail + "}))",
                    null
                ));
            } catch (JSONException error) {
                Log.e(TAG, "Could not dispatch the WebView download event.", error);
            }
        });
    }
}
