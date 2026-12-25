package com.pocketdevlab.app;

import android.accounts.AccountManager;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.pocketdevlab.app.linux.CliBridge;
import com.pocketdevlab.app.linux.LinuxManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Quantum Lab shell.
 *
 * Serves the bundled PWA from assets over a virtual https origin (app.local) so that
 * localStorage, IndexedDB, fetch() and WebCrypto behave cleanly offline, and provides
 * an Android Keystore-backed encrypted vault, native document export, and HTTPS CORS bridge.
 */
public class MainActivity extends Activity {

    private static final String TAG = "QuantumLab";
    private static final String APP_HOST = "app.local";
    private static final String START_URL = "https://" + APP_HOST + "/index.html";
    private static final int REQ_FILE_CHOOSER = 4127;
    private static final int REQ_EXPORT_FILE = 4128;
    private static final int REQ_GMAIL_PICKER = 4129;
    private static final String UPDATE_CHANNEL = "quantum_lab_updates";
    private static final String AGENT_WORKING_CHANNEL = "pdl_agent_working";
    private static final int AGENT_WORKING_NOTIFICATION_ID = 4502;

    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String KEY_ALIAS = "pdl_vault_aes_v1";
    private static final String VAULT_PREFS = "pdl_secure_vault";
    private static final String GMAIL_PREFS = "ql_gmail_account";
    private static final int GCM_TAG_BITS = 128;
    private static final int GCM_IV_BYTES = 12;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private byte[] pendingExportBytes;
    private LinuxManager linuxManager;
    private CliBridge cliBridge;
    private BrowserController browserController;
    private AppUpdater appUpdater;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.parseColor("#070b10"));
        getWindow().setNavigationBarColor(Color.parseColor("#070b10"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#070b10"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setUserAgentString(settings.getUserAgentString() + " QuantumLab/1.0.0");

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }

        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);

        linuxManager = new LinuxManager(this, (event, payload) -> emitToWeb(event, payload));
        cliBridge = new CliBridge(this, linuxManager, (event, payload) -> emitToWeb(event, payload));
        browserController = new BrowserController(this);
        appUpdater = new AppUpdater(this, (event, payload) -> emitUpdaterEvent(payload));

        webView.addJavascriptInterface(new NativeBridge(), "PDLNative");
        webView.setWebViewClient(new LocalAssetClient());
        webView.setWebChromeClient(new ShellChromeClient());
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                openExternally(Uri.parse(url));
            }
        });

        setContentView(webView);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.post(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "window.PDLGmail&&window.PDLGmail.onFocus&&window.PDLGmail.onFocus();"
                            + "window.QLHarnesses&&window.QLHarnesses.onFocus&&window.QLHarnesses.onFocus()",
                            null
                    );
                }
            });
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onDestroy() {
        if (appUpdater != null) {
            appUpdater.shutdown();
            appUpdater = null;
        }
        if (cliBridge != null) {
            cliBridge.shutdown();
            cliBridge = null;
        }
        if (linuxManager != null) {
            linuxManager.shutdown();
            linuxManager = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.removeJavascriptInterface("PDLNative");
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    /** Pushes a native Linux event into the WebView's terminal controller. */
    private void emitToWeb(String event, JSONObject payload) {
        if (webView == null) return;
        String json = payload == null ? "{}" : payload.toString();
        String script;
        if ("proxy-status".equals(event)) {
            // Local proxy state is consumed by web/proxy.js through its own event.
            script = "window.dispatchEvent(new CustomEvent('ql:proxy-event',{detail:{event:'proxy-status',payload:JSON.parse("
                    + JSONObject.quote(json) + ")}}))";
        } else {
            script = "window.PDLLinux&&window.PDLLinux.onEvent("
                    + JSONObject.quote(event) + ","
                    + JSONObject.quote(json) + ")";
        }
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(script, null);
            }
        });
    }

    /** Pushes native updater state into the WebView state machine. */
    private void emitUpdaterEvent(JSONObject payload) {
        if (webView == null) return;
        String json = payload == null ? "{}" : payload.toString();
        String script = "window.dispatchEvent(new CustomEvent('ql:updater-event',{detail:JSON.parse("
                + JSONObject.quote(json) + ")}))";
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(script, null);
            }
        });
    }

    private AppUpdater ensureAppUpdater() {
        AppUpdater updater = appUpdater;
        if (updater == null) {
            updater = new AppUpdater(this, (event, payload) -> emitUpdaterEvent(payload));
            appUpdater = updater;
        }
        return updater;
    }

    private void openExternally(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app can open this link", Toast.LENGTH_SHORT).show();
        }
    }

    /* ---------------- Keystore AES-256-GCM Vault ---------------- */

    private synchronized SecretKey getOrCreateVaultKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE_PROVIDER);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.SecretKeyEntry entry = (KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null);
            if (entry != null && entry.getSecretKey() != null) {
                return entry.getSecretKey();
            }
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
        generator.init(spec);
        return generator.generateKey();
    }

    private String encryptSecret(String plaintext) throws Exception {
        SecretKey key = getOrCreateVaultKey();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        byte[] combined = new byte[iv.length + encrypted.length];
        System.arraycopy(iv, 0, combined, 0, iv.length);
        System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);
        return Base64.encodeToString(combined, Base64.NO_WRAP);
    }

    private String decryptSecret(String payload) throws Exception {
        byte[] combined = Base64.decode(payload, Base64.NO_WRAP);
        if (combined.length <= GCM_IV_BYTES) return "";
        byte[] iv = new byte[GCM_IV_BYTES];
        byte[] ciphertext = new byte[combined.length - GCM_IV_BYTES];
        System.arraycopy(combined, 0, iv, 0, GCM_IV_BYTES);
        System.arraycopy(combined, GCM_IV_BYTES, ciphertext, 0, ciphertext.length);
        SecretKey key = getOrCreateVaultKey();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
        byte[] plain = cipher.doFinal(ciphertext);
        return new String(plain, StandardCharsets.UTF_8);
    }

    private String detectKeyProvider(String raw) {
        if (raw == null || raw.length() < 16 || raw.length() > 256 || raw.contains(" ") || raw.contains("\n")) {
            return "";
        }
        if (raw.startsWith("AIza")) return "gemini";
        if (raw.startsWith("sk-or-v1-")) return "openrouter";
        if (raw.startsWith("gsk_")) return "groq";
        if (raw.startsWith("csk-")) return "cerebras";
        if (raw.startsWith("hf_")) return "huggingface";
        if (raw.startsWith("nvapi-")) return "nvidia";
        if (raw.startsWith("ghp_") || raw.startsWith("github_pat_")) return "github-models";
        return "";
    }

    private SharedPreferences vaultPrefs() {
        return getSharedPreferences(VAULT_PREFS, MODE_PRIVATE);
    }

    private SharedPreferences gmailPrefs() {
        return getSharedPreferences(GMAIL_PREFS, MODE_PRIVATE);
    }

    private String getGmailAccountJson() {
        try {
            SharedPreferences prefs = gmailPrefs();
            String email = prefs.getString("email", "");
            if (email == null || email.trim().isEmpty()) {
                return "{\"connected\":false}";
            }
            JSONObject obj = new JSONObject();
            obj.put("connected", true);
            obj.put("email", email.trim());
            obj.put("name", prefs.getString("name", ""));
            obj.put("connectedAt", prefs.getLong("connectedAt", 0L));
            return obj.toString();
        } catch (Exception e) {
            return "{\"connected\":false}";
        }
    }

    private void emitGmailUpdate(String handler, String jsonPayload) {
        if (webView == null) return;
        String script = "window.PDLGmail&&window.PDLGmail." + handler + "&&window.PDLGmail." + handler + "("
                + JSONObject.quote(jsonPayload == null ? "{}" : jsonPayload) + ")";
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(script, null);
            }
        });
    }

    /**
     * Native approval dialog shown before the local OpenAI-compatible proxy
     * is started. NativeBridge calls arrive on a WebView background thread so
     * the latch lets the JS caller receive the result synchronously.
     */
    private boolean requestProxyApproval(int port, String token) {
        if (Looper.myLooper() == Looper.getMainLooper()) return false;
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicBoolean approved = new AtomicBoolean(false);
        String masked = token.length() > 8
                ? token.substring(0, 4) + "…" + token.substring(token.length() - 4)
                : "••••";
        String message = "Expose an OpenAI-compatible endpoint on http://127.0.0.1:" + port
                + "/v1/chat/completions using the encrypted vault token (" + masked + ").\n\n"
                + "The proxy runs with Node inside the bundled Ubuntu/PRoot runtime and binds to "
                + "127.0.0.1 only. Every request must send Authorization: Bearer <token>.";
        runOnUiThread(() -> {
            try {
                if (isFinishing()) {
                    latch.countDown();
                    return;
                }
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Start local proxy?")
                        .setMessage(message)
                        .setPositiveButton("Start proxy", (dialog, which) -> {
                            approved.set(true);
                            latch.countDown();
                        })
                        .setNegativeButton("Cancel", (dialog, which) -> {
                            approved.set(false);
                            latch.countDown();
                        })
                        .setOnCancelListener(dialog -> {
                            approved.set(false);
                            latch.countDown();
                        })
                        .show();
            } catch (Exception e) {
                Log.w(TAG, "Could not show proxy approval dialog", e);
                latch.countDown();
            }
        });
        try {
            latch.await(120, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        return approved.get();
    }

    /** Native bridge exposed only to the local app.local origin. */
    private class NativeBridge {

        @JavascriptInterface
        public boolean isNativeShell() {
            return true;
        }

        /** Opens only Android system settings pages requested by the local Settings UI. */
        @JavascriptInterface
        public boolean openSystemSettings(String page) {
            String action;
            if ("accessibility".equals(page)) {
                action = Settings.ACTION_ACCESSIBILITY_SETTINGS;
            } else if ("developer".equals(page)) {
                action = Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS;
            } else if ("device-admin".equals(page)) {
                action = "android.settings.DEVICE_ADMIN_SETTINGS";
            } else if ("wireless".equals(page)) {
                action = Settings.ACTION_WIRELESS_SETTINGS;
            } else {
                return false;
            }
            try {
                startActivity(new Intent(action));
                return true;
            } catch (ActivityNotFoundException e) {
                Log.w(TAG, "System settings page unavailable: " + page, e);
                return false;
            }
        }

        @JavascriptInterface
        public String getPlatformInfo() {
            try {
                JSONObject obj = new JSONObject();
                obj.put("sdkInt", Build.VERSION.SDK_INT);
                obj.put("release", Build.VERSION.RELEASE);
                obj.put("model", Build.MODEL);
                obj.put("versionName", "1.5.7");
                obj.put("keystore", "AndroidKeyStore-AES256-GCM");
                return obj.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public boolean saveSecret(String name, String value) {
            if (name == null || name.trim().isEmpty()) return false;
            try {
                if (value == null || value.isEmpty()) {
                    vaultPrefs().edit().remove(name).apply();
                    return true;
                }
                String encrypted = encryptSecret(value);
                vaultPrefs().edit().putString(name, encrypted).apply();
                return true;
            } catch (Exception e) {
                Log.e(TAG, "Vault save failed for key=" + name, e);
                return false;
            }
        }

        @JavascriptInterface
        public String getSecret(String name) {
            if (name == null || name.trim().isEmpty()) return "";
            String stored = vaultPrefs().getString(name, null);
            if (stored == null || stored.isEmpty()) return "";
            try {
                return decryptSecret(stored);
            } catch (Exception e) {
                Log.e(TAG, "Vault decrypt failed for key=" + name, e);
                return "";
            }
        }

        @JavascriptInterface
        public boolean hasSecret(String name) {
            if (name == null || name.trim().isEmpty()) return false;
            return vaultPrefs().contains(name);
        }

        @JavascriptInterface
        public boolean deleteSecret(String name) {
            if (name == null || name.trim().isEmpty()) return false;
            vaultPrefs().edit().remove(name).apply();
            return true;
        }

        @JavascriptInterface
        public String listSecretKeys() {
            JSONArray arr = new JSONArray();
            for (String key : vaultPrefs().getAll().keySet()) {
                arr.put(key);
            }
            return arr.toString();
        }

        @JavascriptInterface
        public void clearVault() {
            vaultPrefs().edit().clear().apply();
        }

        /* ---------------- 1-Tap Gmail Account & Key Auto-Detect ---------------- */

        @JavascriptInterface
        public String getGmailAccount() {
            return getGmailAccountJson();
        }

        @JavascriptInterface
        public boolean connectGmailAccount() {
            runOnUiThread(() -> {
                try {
                    Intent intent = AccountManager.newChooseAccountIntent(
                            null,
                            null,
                            new String[]{"com.google"},
                            null,
                            null,
                            null,
                            null
                    );
                    startActivityForResult(intent, REQ_GMAIL_PICKER);
                } catch (Exception e) {
                    Log.e(TAG, "Gmail account chooser failed", e);
                    Toast.makeText(MainActivity.this, "No Google account picker available", Toast.LENGTH_SHORT).show();
                    emitGmailUpdate("onCancelled", "{\"error\":\"unavailable\"}");
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean disconnectGmailAccount() {
            gmailPrefs().edit().clear().apply();
            emitGmailUpdate("onAccount", "{\"connected\":false}");
            return true;
        }

        @JavascriptInterface
        public String peekApiKeyClipboard() {
            final JSONObject result = new JSONObject();
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(() -> {
                try {
                    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemCount() > 0) {
                        ClipData.Item item = cm.getPrimaryClip().getItemAt(0);
                        CharSequence cs = item != null ? item.coerceToText(MainActivity.this) : null;
                        String raw = cs != null ? cs.toString().trim() : "";
                        String provider = detectKeyProvider(raw);
                        if (!provider.isEmpty()) {
                            result.put("found", true);
                            result.put("providerId", provider);
                            result.put("key", raw);
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    latch.countDown();
                }
            });
            try {
                latch.await(450, java.util.concurrent.TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {
            }
            return result.toString();
        }

        @JavascriptInterface
        public void setSystemTheme(boolean isDark) {
            runOnUiThread(() -> {
                int color = Color.parseColor(isDark ? "#070b10" : "#f3f6fa");
                getWindow().setStatusBarColor(color);
                getWindow().setNavigationBarColor(color);
                if (webView != null) {
                    webView.setBackgroundColor(color);
                }
            });
        }

        @JavascriptInterface
        public boolean exportFile(String filename, String mimeType, String base64Data) {
            if (filename == null || base64Data == null) return false;
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                runOnUiThread(() -> {
                    pendingExportBytes = bytes;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(mimeType != null && !mimeType.isEmpty() ? mimeType : "application/octet-stream");
                    intent.putExtra(Intent.EXTRA_TITLE, filename);
                    try {
                        startActivityForResult(intent, REQ_EXPORT_FILE);
                    } catch (ActivityNotFoundException e) {
                        pendingExportBytes = null;
                        Toast.makeText(MainActivity.this, "No document saver available", Toast.LENGTH_SHORT).show();
                    }
                });
                return true;
            } catch (Exception e) {
                Log.e(TAG, "Export failed", e);
                return false;
            }
        }

        @JavascriptInterface
        public boolean installApk(String filename, String base64Data) {
            if (base64Data == null || base64Data.trim().isEmpty()) return false;
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                if (bytes.length < 4 || bytes.length > 120 * 1024 * 1024) return false;
                File dir = new File(getCacheDir(), "apks");
                if (!dir.exists() && !dir.mkdirs()) return false;
                String safe = filename == null ? "app.apk" : filename.replaceAll("[^A-Za-z0-9._-]", "_");
                if (!safe.toLowerCase(Locale.US).endsWith(".apk")) safe += ".apk";
                File apk = new File(dir, safe);
                try (FileOutputStream out = new FileOutputStream(apk)) {
                    out.write(bytes);
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", apk);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> {
                    try {
                        startActivity(intent);
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "No Android package installer available", Toast.LENGTH_LONG).show();
                    }
                });
                return true;
            } catch (Exception e) {
                Log.e(TAG, "APK install handoff failed", e);
                return false;
            }
        }

        @JavascriptInterface
        public boolean notifyAppUpdate(String version, String message) {
            String safeVersion = version == null || version.trim().isEmpty() ? "latest" : version.trim();
            String safeMessage = message == null || message.trim().isEmpty()
                    ? "Quantum Lab has been updated."
                    : message.trim();
            runOnUiThread(() -> {
                NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (manager == null) return;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    NotificationChannel channel = new NotificationChannel(
                            UPDATE_CHANNEL, "Quantum Lab updates", NotificationManager.IMPORTANCE_DEFAULT);
                    manager.createNotificationChannel(channel);
                }
                Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? new Notification.Builder(MainActivity.this, UPDATE_CHANNEL)
                        : new Notification.Builder(MainActivity.this);
                builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle("Quantum Lab updated")
                        .setContentText(safeMessage)
                        .setAutoCancel(true)
                        .setStyle(new Notification.BigTextStyle().bigText(safeMessage + " (v" + safeVersion + ")"));
                manager.notify(1401, builder.build());
            });
            return true;
        }

        /* ---------------- mobile optimization (foreground service + wake lock) ---------------- */

        @JavascriptInterface
        public void mobileOptimizationStart(String reason) {
            MobileOptimizationService.startWork(reason);
        }

        @JavascriptInterface
        public void mobileOptimizationStop() {
            MobileOptimizationService.stopWork();
        }

        /* ---------------- local OpenAI-compatible proxy (server/proxy.mjs) ---------------- */

        @JavascriptInterface
        public String proxyStart(String token, int port, String baseUrl) {
            JSONObject result = new JSONObject();
            try {
                if (linuxManager == null) {
                    result.put("ok", false);
                    result.put("error", "Linux runtime unavailable");
                    return result.toString();
                }
                if (token == null || !token.matches("[A-Za-z0-9_-]{16,128}")) {
                    result.put("ok", false);
                    result.put("error", "Invalid proxy token (16-128 safe characters required)");
                    return result.toString();
                }
                if (port < 1024 || port > 65535) {
                    result.put("ok", false);
                    result.put("error", "Proxy port must be between 1024 and 65535");
                    return result.toString();
                }
                if (!requestProxyApproval(port, token)) {
                    result.put("ok", false);
                    result.put("code", "APPROVAL_CANCELLED");
                    result.put("error", "Proxy start cancelled");
                    return result.toString();
                }
                return linuxManager.startLocalProxy(token, port, baseUrl);
            } catch (Exception e) {
                try {
                    result.put("ok", false);
                    result.put("error", e.getMessage() != null ? e.getMessage() : "Could not start proxy");
                } catch (Exception ignored) { }
                return result.toString();
            }
        }

        @JavascriptInterface
        public String proxyStop() {
            if (linuxManager == null) return "{\"ok\":false,\"running\":false,\"error\":\"Linux runtime unavailable\"}";
            return linuxManager.stopLocalProxy();
        }

        @JavascriptInterface
        public String proxyStatus() {
            if (linuxManager == null) return "{\"ok\":false,\"running\":false}";
            return linuxManager.localProxyStatus();
        }

        /* ---------------- agent working notification ---------------- */

        @JavascriptInterface
        public void notifyAgentWorking(boolean working) {
            runOnUiThread(() -> {
                NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (manager == null) return;
                if (working) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        NotificationChannel channel = new NotificationChannel(
                                AGENT_WORKING_CHANNEL, "Quantum Lab agents", NotificationManager.IMPORTANCE_LOW);
                        manager.createNotificationChannel(channel);
                    }
                    Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                            ? new Notification.Builder(MainActivity.this, AGENT_WORKING_CHANNEL)
                            : new Notification.Builder(MainActivity.this);
                    builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                            .setContentTitle("Quantum Lab")
                            .setContentText("An agent is actively working")
                            .setOngoing(true)
                            .setAutoCancel(false);
                    manager.notify(AGENT_WORKING_NOTIFICATION_ID, builder.build());
                } else {
                    manager.cancel(AGENT_WORKING_NOTIFICATION_ID);
                }
            });
        }

        /* ---------------- bundled Linux runtime (PRoot) ---------------- */

        @JavascriptInterface
        public String linuxStatus() {
            return linuxManager == null ? "{}" : linuxManager.statusJson();
        }

        @JavascriptInterface
        public void linuxInstall(String requestId) {
            if (linuxManager != null) linuxManager.install(requestId);
        }

        @JavascriptInterface
        public void linuxReset(String requestId) {
            if (linuxManager != null) linuxManager.reset(requestId);
        }

        @JavascriptInterface
        public void linuxStart(int cols, int rows) {
            if (linuxManager != null) linuxManager.start(cols, rows);
        }

        @JavascriptInterface
        public void linuxWrite(String base64) {
            if (linuxManager != null) linuxManager.write(base64);
        }

        @JavascriptInterface
        public void linuxResize(int cols, int rows) {
            if (linuxManager != null) linuxManager.resize(cols, rows);
        }

        @JavascriptInterface
        public void linuxStop() {
            if (linuxManager != null) linuxManager.stop();
        }

        @JavascriptInterface
        public void linuxSetProject(String projectId) {
            if (linuxManager != null) linuxManager.setProject(projectId);
        }

        @JavascriptInterface
        public String linuxSyncWorkspace(String projectId, String filesJson) {
            return linuxManager == null ? "{\"ok\":false}" : linuxManager.syncWorkspace(projectId, filesJson);
        }

        @JavascriptInterface
        public void linuxRunCommand(String command, String requestId) {
            if (linuxManager != null) linuxManager.runCommand(command, requestId);
        }

        @JavascriptInterface
        public void linuxRunStreamCommand(String command, String requestId) {
            if (linuxManager != null) linuxManager.runStreamCommand(command, requestId);
        }

        @JavascriptInterface
        public void linuxRunArgvCommand(String bin, String argsJson, String envJson, String stdinText, String requestId) {
            if (linuxManager != null) linuxManager.runArgvCommand(bin, argsJson, envJson, stdinText, requestId);
        }

        @JavascriptInterface
        public void linuxRunStreamArgv(String bin, String argsJson, String envJson, String stdinText, String requestId) {
            if (linuxManager != null) linuxManager.runStreamArgv(bin, argsJson, envJson, stdinText, requestId);
        }

        @JavascriptInterface
        public void linuxCancelCommand(String requestId) {
            if (linuxManager != null) linuxManager.cancelCommand(requestId);
        }

        @JavascriptInterface
        public boolean linuxRunStreamWrite(String requestId, String text) {
            return linuxManager != null && linuxManager.writeStreamStdin(requestId, text);
        }

        @JavascriptInterface
        public void linuxRunStreamCloseStdin(String requestId) {
            if (linuxManager != null) linuxManager.closeStreamStdin(requestId);
        }

        @JavascriptInterface
        public String linuxEnvStatus() {
            return linuxManager == null ? "{\"available\":false}" : linuxManager.getDevEnvironmentStatus();
        }

        private CliBridge ensureCliBridge() {
            CliBridge bridge = cliBridge;
            if (bridge == null && linuxManager != null) {
                bridge = new CliBridge(MainActivity.this, linuxManager, (event, payload) -> emitToWeb(event, payload));
                cliBridge = bridge;
            }
            return bridge;
        }

        @JavascriptInterface
        public String linuxDiscoverCli(String cliId, String bin, String overridePath) {
            CliBridge bridge = ensureCliBridge();
            return bridge == null ? "{\"ok\":false,\"error\":\"CLI bridge unavailable\"}"
                    : bridge.discoverCli(cliId, bin, overridePath);
        }

        @JavascriptInterface
        public String linuxConfirmAndStartCli(String cliId, String path, String version, String mode) {
            CliBridge bridge = ensureCliBridge();
            return bridge == null ? "{\"ok\":false,\"error\":\"CLI bridge unavailable\"}"
                    : bridge.confirmAndStartCli(cliId, path, version, mode);
        }

        @JavascriptInterface
        public boolean linuxSendCliLine(String cliId, String reqId, String line) {
            CliBridge bridge = ensureCliBridge();
            return bridge != null && bridge.sendCliLine(cliId, reqId, line);
        }

        @JavascriptInterface
        public void linuxStopCli(String cliId) {
            CliBridge bridge = ensureCliBridge();
            if (bridge != null) bridge.stopCli(cliId);
        }

        /* ---------------- in-app APK self-update ---------------- */

        @JavascriptInterface
        public String updaterCheck(String currentVersion) {
            return ensureAppUpdater().checkJson(currentVersion);
        }

        @JavascriptInterface
        public boolean updaterDownload(String apkUrl, String sha256SumsUrl, String expectedFilename, String releasePageUrl) {
            return ensureAppUpdater().download(apkUrl, sha256SumsUrl, expectedFilename, releasePageUrl);
        }

        @JavascriptInterface
        public boolean updaterVerifyAndInstall(String releasePageUrl) {
            return ensureAppUpdater().verifyAndInstall(releasePageUrl);
        }

        @JavascriptInterface
        public String terminalBridgeStart(String token, String portJson, String workspacePath) {
            try {
                int port = portJson != null ? Integer.parseInt(portJson.trim()) : 8787;
                LinuxManager mgr = linuxManager;
                if (mgr == null) return "{\"ok\":false,\"error\":\"Linux manager not initialized\"}";
                String result = mgr.startLocalTerminalBridge(token, port, workspacePath);
                return result;
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"" + e.getMessage() + "\"}";
            }
        }

        @JavascriptInterface
        public String terminalBridgeStop() {
            LinuxManager mgr = linuxManager;
            if (mgr == null) return "{\"ok\":false,\"error\":\"Linux manager not initialized\"}";
            String result = mgr.stopLocalTerminalBridge();
            return result;
        }

        @JavascriptInterface
        public String terminalBridgeStatus() {
            LinuxManager mgr = linuxManager;
            if (mgr == null) return "{\"ok\":false,\"error\":\"Linux manager not initialized\"}";
            String result = mgr.localTerminalBridgeStatus();
            return result;
        }

        @JavascriptInterface
        public boolean updaterOpenUnknownSourcesSettings() {
            return ensureAppUpdater().openUnknownSourcesSettings();
        }

        @JavascriptInterface
        public void updaterRelaunchApp() {
            ensureAppUpdater().relaunchApp();
        }

        @JavascriptInterface
        public String browserAgentCommand(String actionJson) {
            BrowserController controller = browserController;
            if (controller == null) {
                controller = new BrowserController(MainActivity.this);
                browserController = controller;
            }
            return controller.executeCommand(actionJson);
        }

        @JavascriptInterface
        public boolean openBrowserUrl(String url) {
            if (url == null) return false;
            String clean = url.trim();
            if (!clean.startsWith("https://") && !clean.startsWith("http://")) return false;
            runOnUiThread(() -> openExternally(Uri.parse(clean)));
            return true;
        }

        @JavascriptInterface
        public boolean copyToClipboard(String text) {
            if (text == null) return false;
            runOnUiThread(() -> {
                try {
                    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) {
                        cm.setPrimaryClip(ClipData.newPlainText("Quantum Lab", text));
                    }
                } catch (Exception ignored) { }
            });
            return true;
        }

        @JavascriptInterface
        public String nativeHttp(String urlStr, String method, String headersJson, String body) {
            JSONObject result = new JSONObject();
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                String protocol = url.getProtocol() != null ? url.getProtocol().toLowerCase(Locale.US) : "";
                String host = url.getHost() != null ? url.getHost().toLowerCase(Locale.US) : "";
                boolean isLoopback = "localhost".equals(host) || "127.0.0.1".equals(host);
                if (!"https".equals(protocol) && !("http".equals(protocol) && isLoopback)) {
                    result.put("ok", false);
                    result.put("status", 0);
                    result.put("error", "Only HTTPS (or loopback HTTP for local Ollama) is permitted");
                    return result.toString();
                }

                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod(method != null && !method.isEmpty() ? method.toUpperCase(Locale.US) : "GET");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(45000);
                conn.setDoInput(true);

                if (headersJson != null && !headersJson.isEmpty()) {
                    JSONObject hdrs = new JSONObject(headersJson);
                    Iterator<String> keys = hdrs.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        conn.setRequestProperty(k, hdrs.optString(k, ""));
                    }
                }

                if (body != null && !body.isEmpty() && !"GET".equalsIgnoreCase(conn.getRequestMethod()) && !"HEAD".equalsIgnoreCase(conn.getRequestMethod())) {
                    conn.setDoOutput(true);
                    byte[] out = body.getBytes(StandardCharsets.UTF_8);
                    conn.setFixedLengthStreamingMode(out.length);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(out);
                    }
                }

                int status = conn.getResponseCode();
                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String respText = "";
                if (is != null) {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        baos.write(buf, 0, n);
                        if (baos.size() > 2 * 1024 * 1024) break;
                    }
                    respText = new String(baos.toByteArray(), StandardCharsets.UTF_8);
                    is.close();
                }

                JSONObject respHeaders = new JSONObject();
                for (Map.Entry<String, java.util.List<String>> entry : conn.getHeaderFields().entrySet()) {
                    if (entry.getKey() != null && entry.getValue() != null && !entry.getValue().isEmpty()) {
                        respHeaders.put(entry.getKey().toLowerCase(Locale.US), String.join(", ", entry.getValue()));
                    }
                }

                result.put("ok", status >= 200 && status < 300);
                result.put("status", status);
                result.put("body", respText);
                result.put("headers", respHeaders);
                return result.toString();
            } catch (Exception e) {
                try {
                    result.put("ok", false);
                    result.put("status", 0);
                    result.put("error", e.getMessage() != null ? e.getMessage() : "Request failed");
                } catch (Exception ignored) {
                }
                return result.toString();
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
    }

    /** Serves the packaged web app and routes everything else to the system browser. */
    private class LocalAssetClient extends WebViewClient {

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri == null) return false;

            String scheme = uri.getScheme();
            if (scheme == null) return false;

            if (("http".equals(scheme) || "https".equals(scheme)) && APP_HOST.equals(uri.getHost())) {
                return false;
            }
            if ("http".equals(scheme) || "https".equals(scheme)
                    || "mailto".equals(scheme) || "tel".equals(scheme) || "sms".equals(scheme)) {
                openExternally(uri);
                return true;
            }
            return true; // block unknown schemes
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri == null || !APP_HOST.equals(uri.getHost())) {
                return null;
            }
            String path = uri.getPath();
            if (path == null || path.isEmpty() || "/".equals(path)) {
                path = "/index.html";
            }
            return serveAsset(path);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request != null && request.isForMainFrame()) {
                showOfflineError(view);
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                view.getSettings().setForceDark(WebSettings.FORCE_DARK_OFF);
            }
        }
    }

    private WebResourceResponse serveAsset(String path) {
        String clean = path;
        while (clean.startsWith("/")) {
            clean = clean.substring(1);
        }
        if (clean.contains("..")) {
            return notFound();
        }

        String assetPath = "www/" + clean;
        try {
            InputStream stream = getAssets().open(assetPath);
            return new WebResourceResponse(
                    mimeFor(clean),
                    isText(clean) ? "UTF-8" : null,
                    200,
                    "OK",
                    cacheHeaders(),
                    stream
            );
        } catch (IOException first) {
            if (!clean.contains(".")) {
                try {
                    InputStream stream = getAssets().open("www/index.html");
                    return new WebResourceResponse("text/html", "UTF-8", 200, "OK", cacheHeaders(), stream);
                } catch (IOException ignored) {
                    // fall through
                }
            }
            Log.w(TAG, "Asset not found: " + assetPath);
            return notFound();
        }
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", cacheHeaders(),
                new java.io.ByteArrayInputStream("Not found".getBytes()));
    }

    private Map<String, String> cacheHeaders() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-cache");
        return headers;
    }

    private boolean isText(String path) {
        String lower = path.toLowerCase(Locale.US);
        return lower.endsWith(".html") || lower.endsWith(".css") || lower.endsWith(".js")
                || lower.endsWith(".mjs") || lower.endsWith(".json") || lower.endsWith(".svg")
                || lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".webmanifest")
                || lower.endsWith(".xml") || lower.endsWith(".map") || lower.endsWith(".csv");
    }

    private String mimeFor(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".json") || lower.endsWith(".map")) return "application/json";
        if (lower.endsWith(".webmanifest")) return "application/manifest+json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".xml")) return "application/xml";
        if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text/plain";
        return "application/octet-stream";
    }

    private void showOfflineError(WebView view) {
        String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070b10;color:#e8eef6;"
                + "font-family:system-ui,sans-serif;text-align:center;padding:24px}"
                + "h1{font-size:20px;margin:0 0 8px}p{color:#8d9bad;font-size:14px;line-height:1.6;max-width:32ch;margin:0 auto}"
                + ".mark{font-family:monospace;color:#3ddc97;font-size:26px;margin-bottom:14px}</style></head><body>"
                + "<div><div class='mark'>&lt;/&gt;</div><h1>Shell assets missing</h1>"
                + "<p>The bundled interface could not be loaded. Reinstall the APK to restore it.</p></div></body></html>";
        view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    /** Brings up the Android file picker so imports can use the system document provider. */
    private class ShellChromeClient extends WebChromeClient {

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(null);
            }
            filePathCallback = callback;

            Intent intent = params.createIntent();
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            try {
                startActivityForResult(intent, REQ_FILE_CHOOSER);
            } catch (ActivityNotFoundException e) {
                filePathCallback = null;
                Toast.makeText(MainActivity.this, "No file picker available", Toast.LENGTH_SHORT).show();
                return false;
            }
            return true;
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
            Log.d(TAG, consoleMessage.message() + " @" + consoleMessage.lineNumber());
            return true;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        if (requestCode == REQ_GMAIL_PICKER) {
            if (resultCode == RESULT_OK && data != null) {
                String email = data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
                if (email != null && !email.trim().isEmpty()) {
                    String cleanEmail = email.trim();
                    String localPart = cleanEmail.contains("@") ? cleanEmail.substring(0, cleanEmail.indexOf('@')) : cleanEmail;
                    String displayName = localPart.replace('.', ' ').replace('_', ' ').trim();
                    if (!displayName.isEmpty()) {
                        StringBuilder sb = new StringBuilder();
                        for (String part : displayName.split("\\s+")) {
                            if (!part.isEmpty()) {
                                if (sb.length() > 0) sb.append(' ');
                                sb.append(Character.toUpperCase(part.charAt(0))).append(part.substring(1));
                            }
                        }
                        displayName = sb.toString();
                    }
                    gmailPrefs().edit()
                            .putString("email", cleanEmail)
                            .putString("name", displayName)
                            .putLong("connectedAt", System.currentTimeMillis())
                            .apply();
                    emitGmailUpdate("onAccount", getGmailAccountJson());
                    return;
                }
            }
            emitGmailUpdate("onCancelled", "{\"cancelled\":true}");
            return;
        }
        if (requestCode == REQ_EXPORT_FILE) {
            byte[] bytes = pendingExportBytes;
            pendingExportBytes = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && bytes != null) {
                try (OutputStream os = getContentResolver().openOutputStream(data.getData())) {
                    if (os != null) {
                        os.write(bytes);
                        os.flush();
                        Toast.makeText(this, "File saved", Toast.LENGTH_SHORT).show();
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Failed writing exported file", e);
                    Toast.makeText(this, "Failed to save file", Toast.LENGTH_SHORT).show();
                }
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }
}
