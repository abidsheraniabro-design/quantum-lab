package com.pocketdevlab.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * In-app APK self-updater with two explicit stages:
 * 1. download + SHA-256 checksum + package ID + signing-certificate verification
 * 2. install: PackageInstaller.Session in-place update on Android 10+, or
 *    FileProvider ACTION_VIEW fallback on Android 8/9 and older.
 */
final class AppUpdater {

    private static final String TAG = "QuantumLabUpdater";
    private static final String ACTION_INSTALL_RESULT = "com.pocketdevlab.app.ACTION_SELF_UPDATE_RESULT";
    private static final long MAX_APK_BYTES = 150L * 1024L * 1024L;
    private static final long INSTALL_CALLBACK_TIMEOUT_MS = 20_000L;
    private static final String KEY_MISMATCH_MESSAGE =
            "Signing key mismatch: the downloaded APK is signed with a different certificate than the installed app. "
                    + "Android cannot update it in place, so uninstall required because signing key differs. "
                    + "Back up or export your data first, then uninstall Quantum Lab and install the new APK from the release page.";

    interface EventCallback {
        void onEvent(String event, JSONObject payload);
    }

    private final Activity activity;
    private final EventCallback callback;
    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "pdl-updater");
        t.setDaemon(true);
        return t;
    });
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private BroadcastReceiver installReceiver;
    private volatile File pendingApkFile;
    private volatile String pendingExpectedSha;
    private volatile String pendingReleasePageUrl = "";
    private Runnable installCallbackTimeout;
    private volatile boolean busy = false;

    AppUpdater(Activity activity, EventCallback callback) {
        this.activity = activity;
        this.callback = callback;
        registerInstallReceiver();
    }

    void shutdown() {
        cancelInstallCallbackTimeout();
        if (installReceiver != null) {
            try { activity.unregisterReceiver(installReceiver); } catch (Exception ignored) { }
            installReceiver = null;
        }
        executor.shutdownNow();
    }

    String getCapabilityJson() {
        JSONObject obj = new JSONObject();
        try {
            boolean canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                    || activity.getPackageManager().canRequestPackageInstalls();
            PackageInfo pkg = getSelfPackageInfo();
            obj.put("canRequestPackageInstalls", canInstall);
            obj.put("sdkInt", Build.VERSION.SDK_INT);
            obj.put("packageName", activity.getPackageName());
            obj.put("versionName", pkg != null && pkg.versionName != null ? pkg.versionName : "1.6.2");
            obj.put("versionCode", pkg != null ? getVersionCode(pkg) : 1L);
            obj.put("installerMode", usesFileProviderFallback() ? "file_provider" : "package_installer");
            JSONArray certs = new JSONArray();
            for (String hex : extractCertSha256s(pkg)) certs.put(hex);
            obj.put("signingCerts", certs);
        } catch (Exception e) {
            try { obj.put("error", e.getMessage()); } catch (Exception ignored) { }
        }
        return obj.toString();
    }

    /** Used by NativeBridge.updaterCheck(currentVersion). */
    String checkJson(String currentVersion) {
        String capability = getCapabilityJson();
        try {
            JSONObject obj = new JSONObject(capability);
            obj.put("currentVersion", currentVersion == null ? "" : currentVersion);
            return obj.toString();
        } catch (Exception ignored) {
            return capability;
        }
    }

    boolean openUnknownSourcesSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
            return true;
        } catch (Exception e) {
            Log.e(TAG, "Cannot open unknown app sources settings", e);
            return false;
        }
    }

    void relaunchApp() {
        Intent launch = activity.getPackageManager().getLaunchIntentForPackage(activity.getPackageName());
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            activity.startActivity(launch);
            activity.finish();
        }
    }

    /** Stage 1: download and verify. Emits ready_to_install when the APK is trusted. */
    boolean download(final String apkUrl, final String sha256SumsUrl,
                     final String expectedFilename, final String releasePageUrl) {
        if (busy) {
            emitState("error", "An update download is already in progress.", releasePageUrl, 0);
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !activity.getPackageManager().canRequestPackageInstalls()) {
            emitState("needs_permission",
                    "Allow Quantum Lab to install unknown apps in Android settings to update in-place.",
                    releasePageUrl, 0);
            return false;
        }
        cancelInstallCallbackTimeout();
        busy = true;
        executor.execute(() -> {
            File apkFile = null;
            try {
                validateHttpsUrl(apkUrl);
                validateHttpsUrl(sha256SumsUrl);

                emitState("downloading", "Fetching SHA256SUMS.txt…", releasePageUrl, 2);
                String sumsText = downloadSmallText(sha256SumsUrl);
                String expectedSha = parseExpectedSha256(sumsText, expectedFilename);
                if (expectedSha == null || expectedSha.isEmpty()) {
                    throw new IOException("SHA256SUMS.txt does not contain " + expectedFilename);
                }

                File cacheDir = new File(activity.getCacheDir(), "apks");
                if (!cacheDir.isDirectory() && !cacheDir.mkdirs()) {
                    throw new IOException("Cannot create update cache directory");
                }
                apkFile = new File(cacheDir, "quantum-lab-update-" + System.currentTimeMillis() + ".apk");

                downloadFileWithProgress(apkUrl, apkFile, releasePageUrl);

                emitState("verifying", "Verifying SHA-256 checksum…", releasePageUrl, 90);
                String actualSha = sha256File(apkFile);
                if (!expectedSha.equalsIgnoreCase(actualSha)) {
                    deleteQuietly(apkFile);
                    throw new SecurityException("SHA-256 checksum mismatch (expected "
                            + expectedSha.substring(0, 12) + "…, got " + actualSha.substring(0, 12) + "…)");
                }

                emitState("verifying", "Verifying APK signing certificate…", releasePageUrl, 95);
                PackageInfo archiveInfo = getArchivePackageInfo(apkFile.getAbsolutePath());
                if (archiveInfo == null) {
                    deleteQuietly(apkFile);
                    throw new IOException("Downloaded file is not a valid Android APK.");
                }
                if (!activity.getPackageName().equals(archiveInfo.packageName)) {
                    deleteQuietly(apkFile);
                    throw new SecurityException("Package ID mismatch: " + archiveInfo.packageName);
                }

                List<String> installedCerts = extractCertSha256s(getSelfPackageInfo());
                List<String> downloadedCerts = extractCertSha256s(archiveInfo);
                if (!certificatesMatch(installedCerts, downloadedCerts)) {
                    deleteQuietly(apkFile);
                    emitKeyMismatch(releasePageUrl, installedCerts, downloadedCerts);
                    return;
                }

                File previousPending = pendingApkFile;
                if (previousPending != null && !previousPending.equals(apkFile)) {
                    deleteQuietly(previousPending);
                }
                pendingApkFile = apkFile;
                pendingExpectedSha = expectedSha.toLowerCase(Locale.US);
                pendingReleasePageUrl = releasePageUrl == null ? "" : releasePageUrl;
                // HTTP connections and file streams are already closed here (try-with-resources + disconnect).
                // Clear the busy/download-job flag before handing off so the UI cannot stay stuck.
                busy = false;
                emitState("ready_to_install",
                        "Verified SHA-256 checksum and signing certificate. Ready to install.",
                        releasePageUrl, 96);
            } catch (Exception e) {
                deleteQuietly(apkFile);
                pendingApkFile = null;
                pendingExpectedSha = null;
                emitState("error", e.getMessage() != null ? e.getMessage() : "Update failed", releasePageUrl, 0);
            } finally {
                busy = false;
            }
        });
        return true;
    }

    /** Stage 2: re-verify the staged APK and perform the in-place install. */
    boolean verifyAndInstall(String releasePageUrl) {
        final String page = releasePageUrl == null || releasePageUrl.trim().isEmpty()
                ? pendingReleasePageUrl : releasePageUrl;
        if (busy) {
            emitState("error", "An update operation is already in progress.", page, 0);
            return false;
        }
        final File apkFile = pendingApkFile;
        final String expectedSha = pendingExpectedSha;
        if (apkFile == null || !apkFile.isFile() || expectedSha == null || expectedSha.isEmpty()) {
            emitState("error", "No verified update is ready. Check for updates and download again.", page, 0);
            return false;
        }
        busy = true;
        executor.execute(() -> {
            try {
                emitState("verifying", "Re-verifying staged APK before install…", page, 97);
                String actualSha = sha256File(apkFile);
                if (!expectedSha.equalsIgnoreCase(actualSha)) {
                    clearPendingApk(true);
                    throw new SecurityException("Staged APK checksum changed after download.");
                }
                PackageInfo archiveInfo = getArchivePackageInfo(apkFile.getAbsolutePath());
                if (archiveInfo == null) {
                    clearPendingApk(true);
                    throw new IOException("Downloaded file is not a valid Android APK.");
                }
                if (!activity.getPackageName().equals(archiveInfo.packageName)) {
                    clearPendingApk(true);
                    throw new SecurityException("Package ID mismatch: " + archiveInfo.packageName);
                }
                List<String> installedCerts = extractCertSha256s(getSelfPackageInfo());
                List<String> downloadedCerts = extractCertSha256s(archiveInfo);
                if (!certificatesMatch(installedCerts, downloadedCerts)) {
                    clearPendingApk(true);
                    emitKeyMismatch(page, installedCerts, downloadedCerts);
                    return;
                }

                emitState("installing", "Starting Android package installer…", page, 98);
                if (usesFileProviderFallback()) {
                    installViaFileProvider(apkFile, page);
                } else {
                    installViaPackageInstaller(apkFile);
                }
            } catch (Exception e) {
                emitState("error", e.getMessage() != null ? e.getMessage() : "Install failed", page, 0);
            } finally {
                busy = false;
            }
        });
        return true;
    }

    private boolean usesFileProviderFallback() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.Q;
    }

    private void installViaPackageInstaller(File apkFile) throws IOException {
        PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(activity.getPackageName());
        params.setSize(apkFile.length());
        int sessionId = installer.createSession(params);
        PackageInstaller.Session session = null;
        try {
            session = installer.openSession(sessionId);
            // Close the write stream before commit(); PackageInstallerSession throws
            // IllegalStateException("Files still open") if any session stream is open.
            try (FileInputStream fis = new FileInputStream(apkFile);
                 OutputStream out = session.openWrite("update.apk", 0, apkFile.length())) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = fis.read(buf)) != -1) {
                    out.write(buf, 0, n);
                }
                out.flush();
                session.fsync(out);
            }
            Intent callbackIntent = new Intent(ACTION_INSTALL_RESULT);
            callbackIntent.setPackage(activity.getPackageName());
            callbackIntent.putExtra("sessionId", sessionId);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                flags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent pi = PendingIntent.getBroadcast(activity, sessionId, callbackIntent, flags);
            session.commit(pi.getIntentSender());
            Log.i(TAG, "PackageInstaller session " + sessionId + " committed; waiting for callback");
            scheduleInstallCallbackTimeout(sessionId);
        } catch (Exception e) {
            if (session != null) {
                try { session.abandon(); } catch (Exception ignored) { }
            }
            if (e instanceof IOException) throw (IOException) e;
            throw new IOException("Package installer failed: " + e.getMessage(), e);
        } finally {
            if (session != null) {
                try { session.close(); } catch (Exception ignored) { }
            }
        }
    }

    private void installViaFileProvider(File apkFile, String releasePageUrl) {
        Uri uri = FileProvider.getUriForFile(activity,
                activity.getPackageName() + ".fileprovider", apkFile);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(intent);
                emitState("installed",
                        "Installer opened. Tap Install to update in place, then relaunch Quantum Lab.",
                        releasePageUrl, 100);
            } catch (Exception e) {
                emitState("error",
                        "No Android package installer is available on this device. Download from the release page instead.",
                        releasePageUrl, 0);
            }
        });
    }

    private void registerInstallReceiver() {
        installReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                cancelInstallCallbackTimeout();
                int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                String message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                Log.i(TAG, "PackageInstaller callback status=" + status + " message=" + message);
                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    Intent confirmIntent = getConfirmIntent(intent);
                    if (confirmIntent == null) {
                        Log.e(TAG, "STATUS_PENDING_USER_ACTION without EXTRA_INTENT");
                        emitState("error",
                                "Android did not provide the install confirmation dialog. Tap Install now to retry, or open the release page.",
                                pendingReleasePageUrl, 0);
                        return;
                    }
                    confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.runOnUiThread(() -> {
                        try {
                            Log.i(TAG, "Launching Android install confirmation dialog");
                            activity.startActivity(confirmIntent);
                            emitState("installing",
                                    "Android install dialog opened. Tap Install to continue.",
                                    pendingReleasePageUrl, 99, true);
                        } catch (Exception e) {
                            Log.e(TAG, "Unable to launch install confirmation dialog", e);
                            emitState("error",
                                    "Unable to open Android install dialog: "
                                            + (e.getMessage() != null ? e.getMessage() : "unknown error")
                                            + ". Tap Install now to retry, or open the release page.",
                                    pendingReleasePageUrl, 0);
                        }
                    });
                    return;
                }
                if (status == PackageInstaller.STATUS_SUCCESS) {
                    clearPendingApk(true);
                    emitState("installed", "Update installed! Tap Restart to launch the new version.",
                            pendingReleasePageUrl, 100);
                    return;
                }
                clearPendingApk(true);
                String detail = message != null && !message.isEmpty() ? message : ("Installer status " + status);
                if (detail.toUpperCase(Locale.US).contains("INCOMPATIBLE")
                        || detail.toUpperCase(Locale.US).contains("SIGNATURE")) {
                    emitKeyMismatch(pendingReleasePageUrl, new ArrayList<>(), new ArrayList<>());
                } else {
                    emitState("error", "Install failed: " + detail, pendingReleasePageUrl, 0);
                }
            }
        };
        IntentFilter filter = new IntentFilter(ACTION_INSTALL_RESULT);
        if (Build.VERSION.SDK_INT >= 33) {
            // PackageInstaller delivers its result through a PendingIntent from the
            // system; RECEIVER_NOT_EXPORTED can drop that callback on Android 13+.
            activity.registerReceiver(installReceiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            activity.registerReceiver(installReceiver, filter);
        }
    }

    @SuppressWarnings("deprecation")
    private static Intent getConfirmIntent(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) {
            return intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
        }
        return intent.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    private void scheduleInstallCallbackTimeout(int sessionId) {
        cancelInstallCallbackTimeout();
        installCallbackTimeout = () -> {
            installCallbackTimeout = null;
            Log.e(TAG, "No PackageInstaller callback within "
                    + INSTALL_CALLBACK_TIMEOUT_MS + "ms for session " + sessionId);
            emitState("error",
                    "No Android install dialog appeared within 20 seconds. Tap Install now to retry, or open the release page.",
                    pendingReleasePageUrl, 0);
        };
        mainHandler.postDelayed(installCallbackTimeout, INSTALL_CALLBACK_TIMEOUT_MS);
    }

    private void cancelInstallCallbackTimeout() {
        if (installCallbackTimeout != null) {
            mainHandler.removeCallbacks(installCallbackTimeout);
            installCallbackTimeout = null;
        }
    }

    private void clearPendingApk(boolean deleteFile) {
        File file = pendingApkFile;
        pendingApkFile = null;
        pendingExpectedSha = null;
        if (deleteFile) deleteQuietly(file);
    }

    private boolean hasPendingVerifiedApk() {
        File file = pendingApkFile;
        String sha = pendingExpectedSha;
        return file != null && file.isFile() && sha != null && !sha.isEmpty();
    }

    private void emitKeyMismatch(String releasePageUrl, List<String> installed, List<String> downloaded) {
        JSONObject payload = new JSONObject();
        try {
            payload.put("state", "key_mismatch");
            payload.put("message", KEY_MISMATCH_MESSAGE);
            payload.put("releasePageUrl", releasePageUrl == null ? "" : releasePageUrl);
            payload.put("installedCert", installed.isEmpty() ? "" : installed.get(0));
            payload.put("downloadedCert", downloaded.isEmpty() ? "" : downloaded.get(0));
            payload.put("pendingVerified", false);
        } catch (Exception ignored) { }
        callback.onEvent("updater-state", payload);
    }

    private void emitState(String state, String message, String releasePageUrl, int percent) {
        emitState(state, message, releasePageUrl, percent, false);
    }

    private void emitState(String state, String message, String releasePageUrl, int percent, boolean awaitingUser) {
        JSONObject payload = new JSONObject();
        try {
            payload.put("state", state);
            payload.put("message", message);
            payload.put("percent", percent);
            payload.put("pendingVerified", hasPendingVerifiedApk());
            payload.put("awaitingUser", awaitingUser);
            if (releasePageUrl != null && !releasePageUrl.isEmpty()) {
                payload.put("releasePageUrl", releasePageUrl);
            }
        } catch (Exception ignored) { }
        callback.onEvent("updater-state", payload);
    }

    private static void validateHttpsUrl(String urlStr) throws IOException {
        if (urlStr == null || urlStr.trim().isEmpty()) throw new IOException("Missing URL");
        URL url = new URL(urlStr.trim());
        if (!"https".equalsIgnoreCase(url.getProtocol())) {
            throw new IOException("Update URLs must use HTTPS");
        }
    }

    private String downloadSmallText(String urlStr) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(30000);
        conn.setInstanceFollowRedirects(true);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new IOException("HTTP " + code + " fetching checksums");
            try (InputStream is = conn.getInputStream();
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = is.read(buf)) != -1) {
                    if (baos.size() + n > 512 * 1024) throw new IOException("SHA256SUMS.txt too large");
                    baos.write(buf, 0, n);
                }
                return new String(baos.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            conn.disconnect();
        }
    }

    private void downloadFileWithProgress(String urlStr, File dest, String releasePageUrl) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(60000);
        conn.setInstanceFollowRedirects(true);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) throw new IOException("APK download failed: HTTP " + code);
            long total = conn.getContentLengthLong();
            if (total > MAX_APK_BYTES) throw new IOException("APK exceeds maximum allowed size");
            long written = 0;
            int lastPct = 0;
            try (InputStream is = conn.getInputStream();
                 FileOutputStream fos = new FileOutputStream(dest)) {
                byte[] buf = new byte[32 * 1024];
                int n;
                while ((n = is.read(buf)) != -1) {
                    written += n;
                    if (written > MAX_APK_BYTES) throw new IOException("APK exceeds maximum allowed size");
                    fos.write(buf, 0, n);
                    int pct = total > 0 ? Math.min(88, 5 + (int) ((written * 83L) / total)) : 25;
                    if (pct - lastPct >= 4) {
                        lastPct = pct;
                        emitState("downloading", "Downloading APK… " + (written / (1024 * 1024)) + " MB", releasePageUrl, pct);
                    }
                }
            }
        } finally {
            conn.disconnect();
        }
    }

    static String parseExpectedSha256(String sumsText, String filename) {
        if (sumsText == null || filename == null) return "";
        String target = filename.trim();
        for (String line : sumsText.split("\\r?\\n")) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) continue;
            String[] parts = trimmed.split("\\s+", 2);
            if (parts.length < 2) continue;
            String hex = parts[0].toLowerCase(Locale.US);
            String name = parts[1].replaceFirst("^\\*", "").trim();
            if (hex.matches("[0-9a-f]{64}") && (name.equals(target) || name.endsWith("/" + target))) {
                return hex;
            }
        }
        return "";
    }

    private static String sha256File(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream is = new FileInputStream(file)) {
            byte[] buf = new byte[32 * 1024];
            int n;
            while ((n = is.read(buf)) != -1) md.update(buf, 0, n);
        }
        return toHex(md.digest());
    }

    @SuppressWarnings("deprecation")
    private PackageInfo getSelfPackageInfo() throws PackageManager.NameNotFoundException {
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
        return activity.getPackageManager().getPackageInfo(activity.getPackageName(), flags);
    }

    @SuppressWarnings("deprecation")
    private PackageInfo getArchivePackageInfo(String apkPath) {
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
        return activity.getPackageManager().getPackageArchiveInfo(apkPath, flags);
    }

    @SuppressWarnings("deprecation")
    private static long getVersionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static List<String> extractCertSha256s(PackageInfo info) {
        List<String> out = new ArrayList<>();
        if (info == null) return out;
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && info.signingInfo != null) {
                SigningInfo si = info.signingInfo;
                sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
            } else {
                sigs = info.signatures;
            }
            if (sigs != null) {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                for (Signature sig : sigs) {
                    if (sig == null) continue;
                    md.reset();
                    out.add(toHex(md.digest(sig.toByteArray())));
                }
            }
        } catch (Exception ignored) { }
        return out;
    }

    private static boolean certificatesMatch(List<String> installed, List<String> downloaded) {
        if (installed.isEmpty() || downloaded.isEmpty()) return false;
        for (String cert : installed) {
            if (downloaded.contains(cert)) return true;
        }
        return false;
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format(Locale.US, "%02x", b & 0xff));
        return sb.toString();
    }

    private static void deleteQuietly(File f) {
        if (f != null && f.exists()) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }
}
