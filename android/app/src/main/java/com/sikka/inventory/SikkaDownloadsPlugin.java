package com.sikka.inventory;

import android.Manifest;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.ClipData;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import androidx.appcompat.app.AlertDialog;
import androidx.core.app.ActivityCompat;
import androidx.core.content.FileProvider;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

@CapacitorPlugin(
    name = "SikkaDownloads",
    permissions = {
        @Permission(
            alias = "storage",
                strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }
        )
    }
)
public class SikkaDownloadsPlugin extends Plugin {
    private static final String TAG = "SikkaDownloads";
    private static final String STORAGE_PERMISSION_DENIED = "STORAGE_PERMISSION_DENIED";
    private final Map<Long, PluginCall> pendingDownloads = new HashMap<>();
    private BroadcastReceiver downloadReceiver;

    @PluginMethod
    public void saveFile(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            requestLegacyStoragePermission(call);
            return;
        }
        saveFileWithGrantedAccess(call);
    }

    @PluginMethod
    public void downloadUrl(PluginCall call) {
        String value = call.getString("url");
        if (value == null || value.isEmpty()) {
            call.reject("A download URL is required.");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            requestLegacyStoragePermission(call);
            return;
        }
        enqueueDownload(call);
    }

    @PluginMethod
    public void recordStackCardTap(PluginCall call) {
        try {
            String details = "stackCardId=" + call.getString("stackCardId", "")
                + ", plantCode=" + call.getString("plantCode", "")
                + ", binNo=" + call.getString("binNo", "")
                + ", materialCode=" + call.getString("materialCode", "");
            NativeCrashReportStore.recordStackCardTap(getContext(), details);
            call.resolve();
        } catch (RuntimeException error) {
            Log.e(TAG, "Could not record Stack Card tap diagnostics.", error);
            call.reject("Could not record Stack Card tap diagnostics.", error);
        }
    }

    private void requestLegacyStoragePermission(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) {
            performLegacyOperation(call);
            return;
        }

        SharedPreferences preferences = getContext().getSharedPreferences("sikka_permissions", 0);
        boolean previouslyRequested = preferences.getBoolean("legacy_download_storage_requested", false);
        if (previouslyRequested && !canShowPermissionRationale()) {
            rejectStoragePermission(call);
            return;
        }

        new AlertDialog.Builder(getActivity())
            .setTitle("Save reports to Downloads")
            .setMessage("Allow storage access to save Stack Card PDFs and reports in Downloads.")
            .setPositiveButton("Continue", (dialog, which) -> {
                preferences.edit().putBoolean("legacy_download_storage_requested", true).apply();
                requestPermissionForAlias("storage", call, "storagePermissionResult");
            })
            .setNegativeButton("Cancel", (dialog, which) -> call.reject("Storage permission was not granted.", STORAGE_PERMISSION_DENIED))
            .setOnCancelListener(dialog -> call.reject("Storage permission request was cancelled.", STORAGE_PERMISSION_DENIED))
            .show();
    }

    private boolean canShowPermissionRationale() {
        return ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), Manifest.permission.WRITE_EXTERNAL_STORAGE);
    }

    private void rejectStoragePermission(PluginCall call) {
        call.reject(
            "Storage access is denied. Open app settings to allow saving files to Downloads.",
            STORAGE_PERMISSION_DENIED
        );
    }

    @PermissionCallback
    private void storagePermissionResult(PluginCall call) {
        if (getPermissionState("storage") != PermissionState.GRANTED) {
            rejectStoragePermission(call);
            return;
        }
        performLegacyOperation(call);
    }

    private void performLegacyOperation(PluginCall call) {
        if (call.getString("url") != null) {
            enqueueDownload(call);
        } else {
            saveFileWithGrantedAccess(call);
        }
    }

    private void saveFileWithGrantedAccess(PluginCall call) {
        String encodedData = call.getString("data");
        String fileName = safeFileName(call.getString("fileName"));
        String mimeType = call.getString("mimeType");
        if (encodedData == null || encodedData.isEmpty() || fileName.isEmpty() || mimeType == null || mimeType.isEmpty()) {
            call.reject("File data, name and type are required.");
            return;
        }

        try {
            byte[] bytes = Base64.decode(encodedData, Base64.DEFAULT);
            Uri uri = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? saveWithMediaStore(bytes, fileName, mimeType)
                : saveWithLegacyStorage(bytes, fileName);
            JSObject result = new JSObject();
            result.put("uri", uri.toString());
            result.put("fileName", fileName);
            call.resolve(result);
        } catch (IOException | IllegalArgumentException error) {
            Log.e(TAG, "Could not save a generated report.", error);
            call.reject("Unable to save the file to Downloads.", error);
        }
    }

    private Uri saveWithMediaStore(byte[] bytes, String fileName, String mimeType) throws IOException {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
        values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("Downloads storage did not provide a file URI.");

        try (OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
            if (output == null) throw new IOException("Downloads storage could not open the file.");
            output.write(bytes);
        } catch (IOException error) {
            getContext().getContentResolver().delete(uri, null, null);
            throw error;
        }

        ContentValues completed = new ContentValues();
        completed.put(MediaStore.Downloads.IS_PENDING, 0);
        getContext().getContentResolver().update(uri, completed, null, null);
        return uri;
    }

    private Uri saveWithLegacyStorage(byte[] bytes, String fileName) throws IOException {
        File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        if (!downloads.exists() && !downloads.mkdirs()) throw new IOException("Downloads folder could not be created.");
        File file = new File(downloads, fileName);
        try (FileOutputStream output = new FileOutputStream(file)) {
            output.write(bytes);
        }
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
    }

    private void enqueueDownload(PluginCall call) {
        String value = call.getString("url");
        String fileName = safeFileName(call.getString("fileName"));
        String mimeType = call.getString("mimeType", "application/octet-stream");
        Uri uri = Uri.parse(value);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || fileName.isEmpty()) {
            call.reject("Only valid HTTPS download links can be saved.");
            return;
        }

        DownloadManager manager = (DownloadManager) getContext().getSystemService(android.content.Context.DOWNLOAD_SERVICE);
        if (manager == null) {
            call.reject("Android Downloads is unavailable on this device.");
            return;
        }

        try {
            ensureDownloadReceiver();
            DownloadManager.Request request = new DownloadManager.Request(uri)
                .setTitle(fileName)
                .setDescription("Sikka Inventory report")
                .setMimeType(mimeType)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false);
            String cookie = CookieManager.getInstance().getCookie(value);
            if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
            WebSettings settings = getBridge().getWebView().getSettings();
            request.addRequestHeader("User-Agent", settings.getUserAgentString());
            long downloadId = manager.enqueue(request);
            synchronized (pendingDownloads) {
                pendingDownloads.put(downloadId, call);
            }
        } catch (Exception error) {
            Log.e(TAG, "Could not start the download.", error);
            call.reject("Unable to start the download.", error);
        }
    }

    private void ensureDownloadReceiver() {
        if (downloadReceiver != null) return;
        downloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
                long downloadId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                PluginCall call;
                synchronized (pendingDownloads) {
                    call = pendingDownloads.remove(downloadId);
                }
                if (call == null) return;

                DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
                if (manager == null) {
                    call.reject("Android Downloads is unavailable.");
                    return;
                }
                try (Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(downloadId))) {
                    if (cursor == null || !cursor.moveToFirst()) {
                        call.reject("Android could not confirm the downloaded file.");
                        return;
                    }
                    int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    if (status != DownloadManager.STATUS_SUCCESSFUL) {
                        int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                        manager.remove(downloadId);
                        call.reject("Android could not download the file (DownloadManager reason " + reason + ").");
                        return;
                    }

                    Uri fileUri = manager.getUriForDownloadedFile(downloadId);
                    if (fileUri == null) {
                        call.reject("Android completed the download but did not provide a file to open.");
                        return;
                    }
                    JSObject result = new JSObject();
                    result.put("uri", fileUri.toString());
                    result.put("fileName", cursor.getString(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)));
                    call.resolve(result);
                } catch (Exception error) {
                    Log.e(TAG, "Could not finish the downloaded file.", error);
                    call.reject("Unable to verify the downloaded file.", error);
                }
            }
        };
        ContextCompat.registerReceiver(
            getContext(),
            downloadReceiver,
            new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    @Override
    protected void handleOnDestroy() {
        if (downloadReceiver != null) {
            getContext().unregisterReceiver(downloadReceiver);
            downloadReceiver = null;
        }
        synchronized (pendingDownloads) {
            pendingDownloads.clear();
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
                try {
                    getActivity().startActivity(intent);
                } catch (Exception error) {
                    getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                }
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
                getActivity().startActivity(intent);
            }
            call.resolve();
        } catch (Exception error) {
            Log.e(TAG, "Could not open app settings.", error);
            call.reject("Unable to open app settings.", error);
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        launchFileIntent(call, Intent.ACTION_VIEW, false);
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        launchFileIntent(call, Intent.ACTION_SEND, true);
    }

    @PluginMethod
    public void setZoomEnabled(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) {
            call.reject("The zoom setting is required.");
            return;
        }
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setSupportZoom(enabled);
        settings.setBuiltInZoomControls(enabled);
        settings.setDisplayZoomControls(false);
        call.resolve();
    }

    @PluginMethod
    public void printCurrentPage(PluginCall call) {
        String title = call.getString("title");
        if (title == null || title.trim().isEmpty()) {
            call.reject("A print job title is required.");
            return;
        }
        PrintManager printManager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
        if (printManager == null) {
            call.reject("Android printing is unavailable on this device.");
            return;
        }
        try {
            PrintAttributes attributes = new PrintAttributes.Builder()
                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                .build();
            printManager.print(title, getBridge().getWebView().createPrintDocumentAdapter(title), attributes);
            call.resolve();
        } catch (Exception error) {
            Log.e(TAG, "Could not open the Android print dialog.", error);
            call.reject("Unable to open the Android print dialog.", error);
        }
    }

    private void launchFileIntent(PluginCall call, String action, boolean chooser) {
        String value = call.getString("uri");
        String mimeType = call.getString("mimeType");
        if (value == null || mimeType == null) {
            call.reject("A saved file URI and type are required.");
            return;
        }

        try {
            Uri sourceUri = Uri.parse(value);
            Uri uri = "application/pdf".equalsIgnoreCase(mimeType)
                ? copyPdfToFileProvider(sourceUri, call.getString("fileName", "StackCard.pdf"))
                : sourceUri;
            Intent intent = new Intent(action);
            if (chooser) {
                intent.setType(mimeType);
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                intent.putExtra(Intent.EXTRA_TITLE, call.getString("title", "Share file"));
            } else {
                intent.setDataAndType(uri, mimeType);
            }
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.setClipData(ClipData.newUri(getContext().getContentResolver(), "Sikka Inventory file", uri));
            getActivity().startActivity(chooser ? Intent.createChooser(intent, "Share file") : intent);
            call.resolve();
        } catch (Exception error) {
            Log.e(TAG, chooser ? "Could not share the saved file." : "Could not open the saved file.", error);
            call.reject(chooser ? "Unable to share the downloaded file." : "No app could open this file.", error);
        }
    }

    private Uri copyPdfToFileProvider(Uri sourceUri, String fileName) throws IOException {
        if (!"content".equalsIgnoreCase(sourceUri.getScheme())) {
            throw new IOException("The PDF download did not provide a secure content URI.");
        }
        File directory = new File(getContext().getCacheDir(), "downloaded");
        if (!directory.exists() && !directory.mkdirs()) {
            throw new IOException("The private PDF cache could not be created.");
        }
        String safeName = safeFileName(fileName);
        if (safeName.isEmpty()) safeName = "StackCard.pdf";
        File target = new File(directory, System.nanoTime() + "-" + safeName);
        try (InputStream input = getContext().getContentResolver().openInputStream(sourceUri);
             FileOutputStream output = new FileOutputStream(target)) {
            if (input == null) throw new IOException("The downloaded PDF could not be opened.");
            byte[] buffer = new byte[16 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            output.flush();
            output.getFD().sync();
        } catch (IOException error) {
            if (target.exists() && !target.delete()) {
                Log.w(TAG, "Could not remove an incomplete PDF cache file.");
            }
            throw error;
        }
        return FileProvider.getUriForFile(
            getContext(),
            getContext().getPackageName() + ".fileprovider",
            target
        );
    }

    private String safeFileName(String fileName) {
        if (fileName == null) return "";
        return fileName.replaceAll("[^A-Za-z0-9._-]", "_");
    }
}
