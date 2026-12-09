package com.sikka.inventory;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.Environment;
import android.os.Message;
import android.provider.Settings;
import android.util.Log;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.webkit.WebResourceRequest;
import android.widget.Toast;
import android.widget.ScrollView;
import android.widget.TextView;
import android.content.ClipData;
import android.content.ClipboardManager;
import org.json.JSONObject;
import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.AlertDialog;
import androidx.core.app.ActivityCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.BridgeWebChromeClient;
import android.webkit.RenderProcessGoneDetail;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "SikkaInventory";
    private static final String RENDERER_PREFS = "sikka_renderer_recovery";
    private static final String LAST_APP_PAGE_URL = "last_app_page_url";
    private static final String RECOVERY_URL = "recovery_url";
    private static boolean processInitialized;
    private boolean rendererRecoveryInProgress;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        boolean coldStart = !processInitialized;
        processInitialized = true;
        NativeCrashReportStore.installUncaughtExceptionHandler(this);
        registerPlugin(SikkaDownloadsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        WebView.setWebContentsDebuggingEnabled(
            (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0
        );

        WebView webView = getBridge().getWebView();
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        webView.getSettings().setSupportMultipleWindows(false);
        String appUserAgent = webView.getSettings().getUserAgentString();
        if (!appUserAgent.contains("SikkaInventoryAndroidWebView")) {
            webView.getSettings().setUserAgentString(appUserAgent + " SikkaInventoryAndroidWebView");
        }
        NativeCrashReportStore.recordBreadcrumb(this, "activity-created", "coldStart=" + coldStart);
        installCrashAwareWebViewClient();
        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                Log.w(TAG, "Blocked a request to open a second WebView window.");
                NativeCrashReportStore.recordBreadcrumb(
                    MainActivity.this,
                    "create-window-blocked",
                    "isDialog=" + isDialog + ", isUserGesture=" + isUserGesture
                );
                return false;
            }
        });
        webView.setDownloadListener((url, downloadUserAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                Uri downloadUri = Uri.parse(url);
                String scheme = downloadUri.getScheme();
                if (!"https".equalsIgnoreCase(scheme)
                    && !"blob".equalsIgnoreCase(scheme)
                    && !"data".equalsIgnoreCase(scheme)) {
                    throw new IllegalArgumentException("Unsupported download URL scheme.");
                }
                if ("data".equalsIgnoreCase(scheme) && url.length() > 8 * 1024 * 1024) {
                    throw new IllegalArgumentException("This data URL is too large to safely pass to Android Downloads.");
                }
                String normalizedMimeType = mimeType == null ? "application/octet-stream" : mimeType;
                NativeCrashReportStore.recordBreadcrumb(
                    MainActivity.this,
                    "download-start",
                    "url=" + url + ", mimeType=" + normalizedMimeType
                );
                String fileName = URLUtil.guessFileName(url, contentDisposition, normalizedMimeType);
                JSONObject detail = new JSONObject();
                detail.put("url", url);
                detail.put("fileName", fileName);
                detail.put("mimeType", normalizedMimeType);
                detail.put("contentLength", contentLength);
                boolean posted = webView.post(() -> webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('sikka-native-download',{detail:" + detail + "}))",
                    null
                ));
                if (!posted) throw new IllegalStateException("The WebView could not queue the download event.");
            } catch (Exception error) {
                Log.e(TAG, "Could not hand the WebView download to the native download bridge.", error);
                showDownloadErrorToast();
            }
        });
        restorePageAfterRendererRecovery(webView);
        boolean hasCrashReport = false;
        if (coldStart) {
            NativeCrashReportStore.capturePreviousProcessExit(this);
            hasCrashReport = showLastCrashReport();
        }
        if (!hasCrashReport) requestStorageAccessOnFirstLaunch();
    }

    private void installCrashAwareWebViewClient() {
        com.getcapacitor.Bridge bridge = getBridge();
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                NativeCrashReportStore.recordBreadcrumb(MainActivity.this, "url-loaded", url);
                if (isAppPageUrl(url)) {
                    getSharedPreferences(RENDERER_PREFS, MODE_PRIVATE).edit()
                        .putString(LAST_APP_PAGE_URL, url)
                        .apply();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleNavigation(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNavigation(url);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                super.onRenderProcessGone(view, detail);
                NativeCrashReportStore.recordBreadcrumb(
                    MainActivity.this,
                    "renderer-gone",
                    "didCrash=" + (detail != null && detail.didCrash())
                        + ", rendererPriorityAtExit=" + (detail == null ? -1 : detail.rendererPriorityAtExit())
                        + ", url=" + view.getUrl()
                );
                if (rendererRecoveryInProgress) return true;
                rendererRecoveryInProgress = true;

                String currentUrl = view.getUrl();
                String reloadUrl = isAppPageUrl(currentUrl)
                    ? currentUrl
                    : getSharedPreferences(RENDERER_PREFS, MODE_PRIVATE).getString(LAST_APP_PAGE_URL, null);
                NativeCrashReportStore.recordWebViewRendererCrash(
                    MainActivity.this,
                    currentUrl,
                    detail != null && detail.didCrash(),
                    detail == null ? -1 : detail.rendererPriorityAtExit()
                );
                getSharedPreferences(RENDERER_PREFS, MODE_PRIVATE).edit()
                    .putString(RECOVERY_URL, reloadUrl)
                    .apply();
                Toast.makeText(
                    MainActivity.this,
                    "Preview could not load, please try again",
                    Toast.LENGTH_LONG
                ).show();

                ViewParent parent = view.getParent();
                if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
                new Handler(Looper.getMainLooper()).post(() -> {
                    if (!isFinishing()) recreate();
                });
                return true;
            }
        });
    }

    private boolean handleNavigation(String value) {
        NativeCrashReportStore.recordBreadcrumb(this, "navigation-request", value);
        Uri uri = null;
        try {
            uri = Uri.parse(value);
            String scheme = uri.getScheme();
            if ("https".equalsIgnoreCase(scheme)
                && isAllowedAppHost(uri.getHost())
                && !isPdfUrl(uri)) {
                return false;
            }
        } catch (RuntimeException error) {
            Log.e(TAG, "Blocked an invalid WebView navigation URL.", error);
        }

        String message = uri != null && isPdfUrl(uri)
            ? "Use Download PDF to save a Stack Card."
            : "This link cannot be opened inside Sikka Inventory.";
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        return true;
    }

    private void showDownloadErrorToast() {
        runOnUiThread(() -> Toast.makeText(
            MainActivity.this,
            "Download could not start. Sikka Inventory is still open.",
            Toast.LENGTH_LONG
        ).show());
    }

    private boolean isAllowedAppHost(String host) {
        return "inventory.sikkaind.com".equalsIgnoreCase(host)
            || "sikka-inventory-eight.vercel.app".equalsIgnoreCase(host);
    }

    private boolean isPdfUrl(Uri uri) {
        String path = uri.getPath();
        if (path == null) return false;
        String normalized = path.toLowerCase(java.util.Locale.ROOT);
        return normalized.endsWith(".pdf") || normalized.endsWith("/pdf");
    }

    private void restorePageAfterRendererRecovery(WebView webView) {
        SharedPreferences preferences = getSharedPreferences(RENDERER_PREFS, MODE_PRIVATE);
        String recoveryUrl = preferences.getString(RECOVERY_URL, null);
        if (recoveryUrl == null || recoveryUrl.isEmpty()) return;
        preferences.edit().remove(RECOVERY_URL).apply();
        webView.postDelayed(() -> {
            if (!isFinishing()) webView.loadUrl(recoveryUrl);
        }, 500);
    }

    private boolean isAppPageUrl(String value) {
        if (value == null || value.isEmpty()) return false;
        Uri uri = Uri.parse(value);
        String scheme = uri.getScheme();
        String path = uri.getPath();
        return ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme))
            && path != null
            && !path.startsWith("/api/")
            && !path.toLowerCase(java.util.Locale.ROOT).endsWith(".pdf");
    }

    private boolean showLastCrashReport() {
        String savedReport = NativeCrashReportStore.readReport(this);
        if (savedReport == null) return false;
        String report = savedReport
            + "\n\n--- Device and WebView ---\n"
            + NativeCrashReportStore.getDeviceAndWebViewDetails()
            + "\n--- Recent breadcrumbs (last 50) ---\n"
            + NativeCrashReportStore.getRecentBreadcrumbs(this);

        TextView content = new TextView(this);
        content.setText(report);
        content.setTextIsSelectable(true);
        int padding = (int) (16 * getResources().getDisplayMetrics().density);
        content.setPadding(padding, padding, padding, padding);
        ScrollView scrollView = new ScrollView(this);
        scrollView.addView(content);
        scrollView.setLayoutParams(new android.view.ViewGroup.LayoutParams(
            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
            (int) (420 * getResources().getDisplayMetrics().density)
        ));

        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("Last crash report")
            .setView(scrollView)
            .setNeutralButton("Copy", null)
            .setPositiveButton("Share", null)
            .setNegativeButton("Dismiss", (ignored, which) -> {
                if (!NativeCrashReportStore.clearReport(this)) {
                    Toast.makeText(this, "Could not delete the crash report.", Toast.LENGTH_SHORT).show();
                }
            })
            .create();
        dialog.setOnShowListener(ignored -> {
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(view -> copyCrashReport(report));
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> shareCrashReport(report));
        });
        dialog.show();
        return true;
    }

    private void copyCrashReport(String report) {
        try {
            ClipboardManager clipboard = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (clipboard == null) throw new IllegalStateException("Clipboard service is unavailable.");
            clipboard.setPrimaryClip(ClipData.newPlainText("Sikka Inventory crash report", report));
            Toast.makeText(this, "Crash report copied.", Toast.LENGTH_SHORT).show();
        } catch (RuntimeException error) {
            Log.e(TAG, "Could not copy the crash report.", error);
            Toast.makeText(this, "Could not copy the crash report.", Toast.LENGTH_LONG).show();
        }
    }

    private void shareCrashReport(String report) {
        Intent shareIntent = new Intent(Intent.ACTION_SEND);
        shareIntent.setType("text/plain");
        shareIntent.putExtra(Intent.EXTRA_SUBJECT, "Sikka Inventory crash report");
        shareIntent.putExtra(Intent.EXTRA_TEXT, report);
        try {
            startActivity(Intent.createChooser(shareIntent, "Share crash report"));
        } catch (android.content.ActivityNotFoundException | SecurityException error) {
            Log.e(TAG, "Could not share the crash report.", error);
            Toast.makeText(this, "No app is available to share the crash report.", Toast.LENGTH_LONG).show();
        }
    }

    private void requestStorageAccessOnFirstLaunch() {
        SharedPreferences preferences = getSharedPreferences("sikka_permissions", MODE_PRIVATE);
        if (preferences.getBoolean("first_launch_storage_access_requested", false)) return;
        preferences.edit().putBoolean("first_launch_storage_access_requested", true).apply();

        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
            if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE },
                    1001
                );
            }
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {
            new AlertDialog.Builder(this)
                .setTitle("Allow all-files access?")
                .setMessage("Sikka Inventory is requesting broad file access. Standard report downloads can still work if you skip this.")
                .setPositiveButton("Continue", (dialog, which) -> openAllFilesAccessSettings())
                .setNegativeButton("Not now", null)
                .show();
        }
    }

    private void openAllFilesAccessSettings() {
        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
        intent.setData(Uri.parse("package:" + getPackageName()));
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException error) {
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
            } catch (Exception fallbackError) {
                Log.e(TAG, "Could not open all-files access settings.", fallbackError);
                Toast.makeText(this, "Unable to open storage access settings.", Toast.LENGTH_LONG).show();
            }
        } catch (Exception error) {
            Log.e(TAG, "Could not open all-files access settings.", error);
            Toast.makeText(this, "Unable to open storage access settings.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        NativeCrashReportStore.recordBreadcrumb(this, "onTrimMemory", "level=" + level);
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        NativeCrashReportStore.recordBreadcrumb(this, "onLowMemory", "Android reported low memory.");
    }
}
