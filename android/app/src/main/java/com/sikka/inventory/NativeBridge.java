package com.sikka.inventory;

import android.app.PendingIntent;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import androidx.annotation.RequiresApi;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Base64;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class NativeBridge {
    private static final int NOTIFICATION_PERMISSION_REQUEST = 4102;
    private static final String NOTIFICATION_CHANNEL_ID = "sikka-transactions";
    private static final String DOWNLOAD_CHANNEL_ID = "sikka-downloads";

    private final MainActivity activity;
    private final ExecutorService saving = Executors.newSingleThreadExecutor();

    NativeBridge(MainActivity activity) {
        this.activity = activity;
        ensureChannels();
    }

    @JavascriptInterface
    public void download(String payload) {
        try {
            JSONObject request = new JSONObject(payload);
            String fileName = safeFileName(request.getString("fileName"));
            String mimeType = request.optString("mimeType", "application/pdf");
            byte[] bytes = Base64.getDecoder().decode(request.getString("base64"));
            if (bytes.length == 0) throw new IllegalArgumentException("Empty PDF");
            saving.execute(() -> saveDownloadedBytes(bytes, fileName, mimeType));
        } catch (Exception error) {
            activity.runOnUiThread(() ->
                Toast.makeText(activity, "Unable to start the PDF download.", Toast.LENGTH_LONG).show()
            );
        }
    }

    @JavascriptInterface
    public void notify(String payload) {
        try {
            JSONObject notification = new JSONObject(payload);
            String type = notification.optString("type", "transactions");
            String title = notification.optString("title", "Sikka Inventory");
            String body = notification.optString("body", "");
            String channelId = "downloads".equals(type) ? DOWNLOAD_CHANNEL_ID : NOTIFICATION_CHANNEL_ID;
            postNotification(channelId, title, body);
        } catch (Exception ignored) {
            // Invalid web payloads must not affect the app or transaction flow.
        }
    }

    @JavascriptInterface
    public void onAuthenticated() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ActivityCompat.checkSelfPermission(activity, android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            activity.requestPermissions(
                new String[]{android.Manifest.permission.POST_NOTIFICATIONS},
                NOTIFICATION_PERMISSION_REQUEST
            );
        }
    }

    private void saveDownloadedBytes(byte[] bytes, String fileName, String mimeType) {
        try {
            Uri savedUri = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? saveWithMediaStore(bytes, fileName, mimeType)
                : saveLegacy(bytes, fileName);
            if (savedUri == null) throw new IllegalStateException("PDF save returned no URI");
            postNotification(DOWNLOAD_CHANNEL_ID, "Download complete", fileName, savedUri, mimeType);
            activity.runOnUiThread(() ->
                Toast.makeText(activity, "PDF downloaded: " + fileName, Toast.LENGTH_LONG).show()
            );
        } catch (Exception error) {
            showDownloadFailure(fileName);
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private Uri saveWithMediaStore(byte[] bytes, String fileName, String mimeType) throws Exception {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
        values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.Downloads.IS_PENDING, 1);

        Uri uri = activity.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("MediaStore URI was not created");
        try (OutputStream output = activity.getContentResolver().openOutputStream(uri, "w")) {
            if (output == null) throw new IllegalStateException("MediaStore output was not available");
            output.write(bytes);
            output.flush();
        }
        values.clear();
        values.put(MediaStore.Downloads.IS_PENDING, 0);
        activity.getContentResolver().update(uri, values, null, null);
        try (ParcelFileDescriptor descriptor =
                 activity.getContentResolver().openFileDescriptor(uri, "r")) {
            if (descriptor == null || descriptor.getStatSize() <= 0) {
                activity.getContentResolver().delete(uri, null, null);
                return null;
            }
        }
        return uri;
    }

    private Uri saveLegacy(byte[] bytes, String fileName) throws Exception {
        if (ActivityCompat.checkSelfPermission(activity, android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
            != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            throw new SecurityException("Storage permission denied");
        }
        File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        if (!downloads.exists() && !downloads.mkdirs()) {
            throw new IllegalStateException("Downloads directory unavailable");
        }
        File file = new File(downloads, fileName);
        try (FileOutputStream output = new FileOutputStream(file)) {
            output.write(bytes);
            output.flush();
        }
        if (!file.isFile() || file.length() <= 0) {
            if (file.exists()) file.delete();
            return null;
        }
        return FileProvider.getUriForFile(
            activity,
            activity.getPackageName() + ".fileprovider",
            file
        );
    }

    private void showDownloadFailure(String fileName) {
        activity.runOnUiThread(() ->
            Toast.makeText(activity, "Download failed or was empty: " + fileName, Toast.LENGTH_LONG).show()
        );
    }

    private void ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = activity.getSystemService(NotificationManager.class);
        if (manager == null) return;
        manager.createNotificationChannel(new NotificationChannel(
            NOTIFICATION_CHANNEL_ID,
            "Transactions",
            NotificationManager.IMPORTANCE_DEFAULT
        ));
        manager.createNotificationChannel(new NotificationChannel(
            DOWNLOAD_CHANNEL_ID,
            "Downloads",
            NotificationManager.IMPORTANCE_DEFAULT
        ));
    }

    private void postNotification(String channelId, String title, String body) {
        postNotification(channelId, title, body, null, null);
    }

    private void postNotification(String channelId, String title, String body, Uri openUri, String mimeType) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ActivityCompat.checkSelfPermission(activity, android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationCompat.Builder notification = new NotificationCompat.Builder(activity, channelId)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT);
        if (openUri != null) {
            Intent openIntent = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(openUri, mimeType == null ? "application/pdf" : mimeType)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
            PendingIntent contentIntent = PendingIntent.getActivity(activity, 0, openIntent, flags);
            notification.setContentIntent(contentIntent);
        }
        NotificationManagerCompat.from(activity).notify((int) (System.currentTimeMillis() % Integer.MAX_VALUE), notification.build());
    }

    private static String safeFileName(String value) {
        String name = value == null ? "" : value.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        if (name.isEmpty()) return "sikka-download.pdf";
        return name.endsWith(".pdf") || name.toLowerCase(Locale.ROOT).endsWith(".pdf") ? name : name + ".pdf";
    }
}
