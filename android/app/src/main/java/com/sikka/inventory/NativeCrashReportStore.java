package com.sikka.inventory;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Process;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.DateFormat;
import java.util.Date;
import java.util.List;

final class NativeCrashReportStore {
    private static final String TAG = "SikkaCrashReport";
    private static final String REPORT_FILE = "last-crash-report.txt";
    private static final String PREFS = "sikka_crash_reports";
    private static final String LAST_EXIT_TIMESTAMP = "last_exit_timestamp";
    private static final String LAST_REPORTED_EXIT_TIMESTAMP = "last_reported_exit_timestamp";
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
                + "Android API: " + Build.VERSION.SDK_INT + "\n"
                + "Thread: " + thread.getName() + "\n\n"
                + stackTrace;
            writeReport(appContext, report, false);
            try {
                if (previous != null) previous.uncaughtException(thread, error);
            } finally {
                Process.killProcess(Process.myPid());
                System.exit(10);
            }
        });
    }

    static void recordWebViewRendererCrash(Context context, String url, boolean crashed, int priority) {
        String report = "Sikka Inventory WebView renderer failure\n"
            + "Time: " + DateFormat.getDateTimeInstance().format(new Date()) + "\n"
            + "Device: " + Build.MANUFACTURER + " " + Build.MODEL + "\n"
            + "Android API: " + Build.VERSION.SDK_INT + "\n"
            + "Renderer crashed: " + crashed + "\n"
            + "Renderer priority at exit: " + priority + "\n"
            + "Page: " + (url == null ? "unknown" : url) + "\n";
        writeReport(context, report, true);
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
            .append("Exit time: ").append(DateFormat.getDateTimeInstance().format(new Date(info.getTimestamp())))
            .append("\n");
        if (info.getStatus() != 0) report.append("Status / signal: ").append(info.getStatus()).append("\n");
        if (info.getDescription() != null && !info.getDescription().isEmpty()) {
            report.append("Description: ").append(info.getDescription()).append("\n");
        }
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
