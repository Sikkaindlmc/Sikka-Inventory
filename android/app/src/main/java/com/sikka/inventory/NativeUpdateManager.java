package com.sikka.inventory;

import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.widget.Toast;

import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class NativeUpdateManager {
    private static final String VERSION_URL = "https://inventory.sikkaind.com/app/version.json";
    private static final String CONFIG_URL = "https://inventory.sikkaind.com/api/app-config";
    private static final String PREFERENCES = "sikka-native";
    private static final ExecutorService NETWORK = Executors.newSingleThreadExecutor();

    private NativeUpdateManager() { }

    static void check(MainActivity activity) {
        NETWORK.execute(() -> {
            fetchAndCacheConfig(activity);
            try {
                JSONObject update = getJson(VERSION_URL);
                long availableCode = update.optLong("versionCode", 0L);
                PackageInfo packageInfo = packageInfo(activity);
                long installedCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? packageInfo.getLongVersionCode() : packageInfo.versionCode;
                if (availableCode <= installedCode || update.optString("apkUrl").isEmpty() || update.optString("sha256").isEmpty()) return;
                activity.runOnUiThread(() -> offerUpdate(activity, update));
            } catch (Exception ignored) {
                // Launch must remain available when the update service is offline or unavailable.
            }
        });
    }

    static void showStoragePermissionRequired(MainActivity activity) {
        new AlertDialog.Builder(activity)
            .setTitle("Storage permission required")
            .setMessage("Storage access is required on this Android version before Sikka Inventory can continue.")
            .setNegativeButton("Open settings", (dialog, which) -> openAppSettings(activity))
            .setPositiveButton("Try again", (dialog, which) -> {
                activity.recreate();
            })
            .setCancelable(false)
            .show();
    }

    private static void fetchAndCacheConfig(Context context) {
        try {
            JSONObject config = getJson(CONFIG_URL);
            context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
                .edit().putString("app-config", config.toString()).apply();
        } catch (Exception ignored) {
            // The previously cached JSON remains available for native code added in a future release.
        }
    }

    private static PackageInfo packageInfo(Context context) throws Exception {
        return context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
    }

    private static void offerUpdate(MainActivity activity, JSONObject update) {
        boolean force = update.optBoolean("force", false);
        String notes = update.optString("notes", "A new version of Sikka Inventory is available.");
        new AlertDialog.Builder(activity)
            .setTitle("Update available")
            .setMessage(notes)
            .setNegativeButton(force ? null : "Later", null)
            .setPositiveButton("Download", (dialog, which) -> beginDownload(activity, update))
            .setCancelable(!force)
            .show();
    }

    private static void beginDownload(MainActivity activity, JSONObject update) {
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(activity, "Allow installs from Sikka Inventory, then check for the update again.", Toast.LENGTH_LONG).show();
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName()));
            activity.startActivity(settings);
            return;
        }

        try {
            String versionName = update.optString("versionName", "update").replaceAll("[^A-Za-z0-9._-]", "_");
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(update.getString("apkUrl")))
                .setTitle("Sikka Inventory update")
                .setDescription("Downloading version " + versionName)
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "SikkaInventory-v" + versionName + ".apk");
            long downloadId = ((DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(request);
            registerDownloadReceiver(activity, downloadId, update.getString("sha256"));
            Toast.makeText(activity, "Update download started.", Toast.LENGTH_SHORT).show();
        } catch (Exception error) {
            Toast.makeText(activity, "Unable to start the update download. Please try again.", Toast.LENGTH_LONG).show();
        }
    }

    private static void registerDownloadReceiver(MainActivity activity, long expectedId, String expectedSha256) {
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                if (completedId != expectedId) return;
                try { context.unregisterReceiver(this); } catch (IllegalArgumentException ignored) { }
                NETWORK.execute(() -> verifyAndInstall(activity, expectedId, expectedSha256));
            }
        };
        ContextCompat.registerReceiver(activity, receiver,
            new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    private static void verifyAndInstall(MainActivity activity, long downloadId, String expectedSha256) {
        DownloadManager manager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        DownloadManager.Query query = new DownloadManager.Query().setFilterById(downloadId);
        try (android.database.Cursor cursor = manager.query(query)) {
            if (cursor == null || !cursor.moveToFirst() ||
                cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) != DownloadManager.STATUS_SUCCESSFUL) {
                activity.runOnUiThread(() -> Toast.makeText(activity, "Update download failed. Please try again.", Toast.LENGTH_LONG).show());
                return;
            }
        }
        Uri apkUri = manager.getUriForDownloadedFile(downloadId);
        String actualSha256 = "";
        try {
            if (apkUri != null) actualSha256 = sha256(activity, apkUri);
        } catch (Exception ignored) {
            // Treat an unreadable download exactly like a failed checksum.
        }
        if (apkUri == null || !actualSha256.equalsIgnoreCase(expectedSha256)) {
            manager.remove(downloadId);
            activity.runOnUiThread(() -> Toast.makeText(activity, "Update verification failed. The download was removed.", Toast.LENGTH_LONG).show());
            return;
        }
        activity.runOnUiThread(() -> {
            Intent install = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(apkUri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                activity.startActivity(install);
            } catch (Exception error) {
                Toast.makeText(activity, "Android could not open the update installer.", Toast.LENGTH_LONG).show();
            }
        });
    }

    private static String sha256(Context context, Uri uri) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new BufferedInputStream(context.getContentResolver().openInputStream(uri))) {
            byte[] buffer = new byte[32 * 1024];
            for (int read; (read = input.read(buffer)) != -1;) digest.update(buffer, 0, read);
        }
        StringBuilder value = new StringBuilder();
        for (byte b : digest.digest()) value.append(String.format("%02x", b));
        return value.toString();
    }

    private static JSONObject getJson(String address) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(10_000);
        connection.setReadTimeout(15_000);
        connection.setRequestProperty("Accept", "application/json");
        try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8 * 1024];
            for (int read; (read = input.read(buffer)) != -1;) output.write(buffer, 0, read);
            return new JSONObject(output.toString("UTF-8"));
        } finally {
            connection.disconnect();
        }
    }

    private static void openAppSettings(Context context) {
        context.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:" + context.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
}
