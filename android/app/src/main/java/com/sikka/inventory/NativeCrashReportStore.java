package com.sikka.inventory;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.webkit.WebView;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;

final class NativeCrashReportStore {
    private static final String TAG = "SikkaCrashReport";
    private static final String REPORT_FILE = "last-crash-report.txt";
    private static final String BREADCRUMBS_FILE = "recent-breadcrumbs.txt";
    private static final int MAX_BREADCRUMBS = 50;
    private static final String PREFS = "sikka_crash_reports";
    private static final String LAST_EXIT_TIMESTAMP = "last_exit_timestamp";
    private static final String LAST_REPORTED_EXIT_TIMESTAMP = "last_reported_exit_timestamp";
    private static final Object FILE_LOCK = new Object();
    private static boolean handlerInstalled;

    private NativeCrashReportStore() {}

    static synchronized void installUncaughtExceptionHandler(Context context) {
        if (handlerInstalled) return;
        handlerInstalled = true;
        Context appContext = context.getApplicationContext();
        Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            StringWriter stackTrace = new StringWriter();
            error.printStackTrace(new PrintWriter(stackTrace));
            String report = "Sikka Inventory uncaught exception\n"
                + "Time: " + DateFormat.getDateTimeInstance().format(new Date()) + "\n"
                + "Device: " + Build.MANUFACTURER + " " + Build.MODEL + "\n"
                + "Android: " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")\n"
                + "Thread: " + thread.getName() + "\n\n"
                + stackTrace;
            recordBreadcrumb(appContext, "uncaught-exception", error.toString());
            writeReport(appContext, report, false);
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }

    static void recordWebViewRendererCrash(Context context, String url, boolean crashed, int priority) {
        String report = "Sikka Inventory WebView renderer failure\n"
            + "Time: " + DateFormat.getDateTimeInstance().format(new Date()) + "\n"
            + "Device: " + Build.MANUFACTURER + " " + Build.MODEL + "\n"
            + "Android: " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")\n"
            + "Renderer crashed: " + crashed + "\n"
            + "Renderer priority at exit: " + priority + "\n"
            + "Page: " + (url == null ? "unknown" : url) + "\n";
        writeReport(context, report, true);
    }

    static void recordBreadcrumb(Context context, String event, String details) {
        String line = DateFormat.getDateTimeInstance().format(new Date())
            + " [" + safeDetail(event) + "] " + safeDetail(details);
        synchronized (FILE_LOCK) {
            File file = breadcrumbsFile(context);
            List<String> lines = readBreadcrumbLines(file);
            lines.add(line);
            if (lines.size() > MAX_BREADCRUMBS) {
                lines = new ArrayList<>(lines.subList(lines.size() - MAX_BREADCRUMBS, lines.size()));
            }
            try (FileOutputStream output = new FileOutputStream(file, false)) {
                for (String item : lines) {
                    output.write((item + "\n").getBytes(StandardCharsets.UTF_8));
                }
                output.flush();
                output.getFD().sync();
            } catch (IOException error) {
                Log.e(TAG, "Could not write the breadcrumb log.", error);
            }
        }
    }

    static void recordStackCardTap(Context context, String details) {
        Runtime runtime = Runtime.getRuntime();
        ActivityManager.MemoryInfo memoryInfo = new ActivityManager.MemoryInfo();
        ActivityManager activityManager = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        String memory = "Runtime.maxMemory=" + runtime.maxMemory();
        if (activityManager != null) {
            try {
                activityManager.getMemoryInfo(memoryInfo);
                memory += ", availMem=" + memoryInfo.availMem + ", lowMemory=" + memoryInfo.lowMemory;
            } catch (RuntimeException error) {
                Log.e(TAG, "Could not capture memory information at Stack Card tap.", error);
                memory += ", ActivityManager.MemoryInfo unavailable";
            }
        } else {
            memory += ", ActivityManager.MemoryInfo unavailable";
        }
        recordBreadcrumb(context, "stack-card-tap", safeDetail(details) + "; " + memory);
    }

    static String getDeviceAndWebViewDetails() {
        String webViewVersion = "unavailable";
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                android.content.pm.PackageInfo webViewPackage = WebView.getCurrentWebViewPackage();
                if (webViewPackage != null) {
                    String version = webViewPackage.versionName == null
                        ? String.valueOf(webViewPackage.versionCode)
                        : webViewPackage.versionName;
                    webViewVersion = webViewPackage.packageName + " " + version;
                }
            }
        } catch (RuntimeException error) {
            Log.e(TAG, "Could not read the Android WebView version.", error);
        }
        return "Device: " + Build.MANUFACTURER + " " + Build.MODEL + "\n"
            + "Android: " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")\n"
            + "WebView: " + webViewVersion + "\n";
    }

    static String getRecentBreadcrumbs(Context context) {
        synchronized (FILE_LOCK) {
            List<String> lines = readBreadcrumbLines(breadcrumbsFile(context));
            if (lines.isEmpty()) return "(no breadcrumbs recorded)";
            StringBuilder result = new StringBuilder();
            for (String line : lines) result.append(line).append('\n');
            return result.toString();
        }
    }

    static void capturePreviousProcessExit(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        ActivityManager activityManager = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (activityManager == null) return;

        try {
            List<ApplicationExitInfo> exits = activityManager.getHistoricalProcessExitReasons(
                context.getPackageName(), 0, 10
            );
            if (exits == null || exits.isEmpty()) return;

            ApplicationExitInfo latest = exits.get(0);
            SharedPreferences preferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            long timestamp = latest.getTimestamp();
            if (timestamp <= preferences.getLong(LAST_EXIT_TIMESTAMP, 0)) return;

            SharedPreferences.Editor editor = preferences.edit().putLong(LAST_EXIT_TIMESTAMP, timestamp);
            if (isUnexpectedExit(latest.getReason())
                && timestamp > preferences.getLong(LAST_REPORTED_EXIT_TIMESTAMP, 0)) {
                String exitDetails = formatExitInfo(latest);
                recordBreadcrumb(context, "previous-process-exit", exitDetails);
                File reportFile = reportFile(context);
                if (reportFile.exists()) {
                    writeReport(context, "\n\nAndroid ApplicationExitInfo\n" + exitDetails, true);
                } else {
                    writeReport(context, "Sikka Inventory process exited unexpectedly\n" + exitDetails, false);
                }
                editor.putLong(LAST_REPORTED_EXIT_TIMESTAMP, timestamp);
            }
            editor.apply();
        } catch (RuntimeException error) {
            Log.e(TAG, "Could not read the previous Android process exit reason.", error);
        }
    }

    static String readReport(Context context) {
        File file = reportFile(context);
        if (!file.isFile()) return null;
        try (FileInputStream input = new FileInputStream(file);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return output.toString(StandardCharsets.UTF_8.name());
        } catch (IOException error) {
            Log.e(TAG, "Could not read the saved crash report.", error);
            return "The crash report exists but could not be read: " + error.getMessage();
        }
    }

    static boolean clearReport(Context context) {
        File file = reportFile(context);
        return !file.exists() || file.delete();
    }

    private static boolean isUnexpectedExit(int reason) {
        return reason == ApplicationExitInfo.REASON_CRASH
            || reason == ApplicationExitInfo.REASON_CRASH_NATIVE
            || reason == ApplicationExitInfo.REASON_LOW_MEMORY
            || reason == ApplicationExitInfo.REASON_ANR
            || reason == ApplicationExitInfo.REASON_SIGNALED;
    }

    private static String formatExitInfo(ApplicationExitInfo info) {
        StringBuilder report = new StringBuilder()
            .append("Exit reason: ").append(exitReasonName(info.getReason()))
            .append(" (code ").append(info.getReason()).append(")\n")
            .append("Status / signal: ").append(info.getStatus()).append("\n")
            .append("Description: ").append(info.getDescription() == null ? "" : info.getDescription()).append("\n")
            .append("Importance: ").append(Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? info.getImportance() : "unavailable").append("\n")
            .append("PSS: ").append(info.getPss()).append(" KB\n")
            .append("RSS: ").append(info.getRss()).append(" KB\n")
            .append("Timestamp: ").append(info.getTimestamp()).append(" (")
            .append(DateFormat.getDateTimeInstance().format(new Date(info.getTimestamp()))).append(")\n");
        return report.toString();
    }

    private static String exitReasonName(int reason) {
        if (reason == ApplicationExitInfo.REASON_CRASH) return "crash";
        if (reason == ApplicationExitInfo.REASON_CRASH_NATIVE) return "native crash";
        if (reason == ApplicationExitInfo.REASON_LOW_MEMORY) return "low memory";
        if (reason == ApplicationExitInfo.REASON_ANR) return "ANR";
        if (reason == ApplicationExitInfo.REASON_SIGNALED) return "signal";
        return "other";
    }

    private static File reportFile(Context context) {
        return new File(context.getFilesDir(), REPORT_FILE);
    }

    private static File breadcrumbsFile(Context context) {
        return new File(context.getFilesDir(), BREADCRUMBS_FILE);
    }

    private static List<String> readBreadcrumbLines(File file) {
        List<String> lines = new ArrayList<>();
        if (!file.isFile()) return lines;
        try (BufferedReader reader = new BufferedReader(
            new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8)
        )) {
            String line;
            while ((line = reader.readLine()) != null) lines.add(line);
        } catch (IOException error) {
            Log.e(TAG, "Could not read the breadcrumb log.", error);
        }
        return lines;
    }

    private static String safeDetail(String value) {
        if (value == null) return "(none)";
        String normalized = value.replace('\r', ' ').replace('\n', ' ');
        return normalized.length() > 2048 ? normalized.substring(0, 2048) : normalized;
    }

    private static void writeReport(Context context, String report, boolean append) {
        try (FileOutputStream output = new FileOutputStream(reportFile(context), append)) {
            output.write(report.getBytes(StandardCharsets.UTF_8));
            output.flush();
            output.getFD().sync();
        } catch (IOException error) {
            Log.e(TAG, "Could not write the crash report.", error);
        }
    }
}
