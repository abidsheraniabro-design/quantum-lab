package com.pocketdevlab.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Isolated in-app WebView controller for agent-driven browser automation.
 *
 * Security invariants:
 * - No PDLNative JS interface is ever attached to the controlled WebView.
 * - Requires explicit per-session user approval and per-URL navigation confirmation.
 * - Rejects file://, javascript:, data:, vbscript:, and other non-http(s) schemes
 *   before WebView.loadUrl is ever called.
 * - Displays a persistent "Agent controlling browser" bar with a Stop button that
 *   clears the page and tears down the controlled WebView.
 */
final class BrowserController {

    private final Activity activity;
    private Dialog dialog;
    private WebView controlledView;
    private TextView urlLabel;
    private volatile boolean sessionApproved = false;
    private volatile boolean stopped = false;
    private volatile boolean allowDangerousOnce = false;
    private volatile String currentUrl = "about:blank";

    BrowserController(Activity activity) {
        this.activity = activity;
    }

    boolean isActive() {
        return sessionApproved && !stopped && dialog != null && dialog.isShowing();
    }

    String executeCommand(String actionJson) {
        JSONObject out = new JSONObject();
        try {
            JSONObject req = new JSONObject(actionJson == null ? "{}" : actionJson);
            String action = req.optString("action", "");
            if ("start".equals(action)) {
                String agent = req.optString("agent", "AI Agent");
                String reason = req.optString("reason", "Inspect and interact with a web page");
                boolean ok = startSession(agent, reason);
                out.put("ok", ok);
                if (!ok) out.put("error", "User declined browser control session");
                return out.toString();
            }
            if ("close".equals(action) || "stop".equals(action)) {
                close();
                out.put("ok", true);
                return out.toString();
            }
            if (!sessionApproved || stopped) {
                out.put("ok", false);
                out.put("error", stopped ? "Browser session stopped by user" : "Browser session not approved");
                return out.toString();
            }
            if ("navigate".equals(action)) {
                return navigate(req.optString("url", ""), req.optBoolean("allowDangerousScheme", false)).toString();
            }
            if ("screenshot".equals(action)) {
                return screenshot().toString();
            }
            if ("click".equals(action)) {
                return click(req.optString("selector", "")).toString();
            }
            if ("type".equals(action)) {
                return type(req.optString("selector", ""), req.optString("text", "")).toString();
            }
            if ("readText".equals(action)) {
                return readText(req.optString("selector", "")).toString();
            }
            if ("waitFor".equals(action)) {
                return waitFor(req.optString("selector", ""), req.optLong("timeoutMs", 5000L)).toString();
            }
            if ("back".equals(action)) {
                return back().toString();
            }
            out.put("ok", false);
            out.put("error", "Unknown browser action: " + action);
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() != null ? e.getMessage() : "Browser command failed");
            } catch (Exception ignored) { }
        }
        return out.toString();
    }

    private boolean startSession(String agentName, String reason) {
        final AtomicBoolean granted = new AtomicBoolean(false);
        final CountDownLatch latch = new CountDownLatch(1);
        activity.runOnUiThread(() -> {
            if (activity.isFinishing()) {
                latch.countDown();
                return;
            }
            new AlertDialog.Builder(activity)
                    .setTitle("Allow Browser Control?")
                    .setMessage(agentName + " wants to open and control an isolated browser view.\n\n"
                            + "Purpose: " + reason + "\n\n"
                            + "You will approve every URL before navigation and can tap Stop at any time. "
                            + "No Quantum Lab keys or vault secrets are shared with the page.")
                    .setCancelable(false)
                    .setPositiveButton("Allow Session", (d, w) -> {
                        stopped = false;
                        sessionApproved = true;
                        ensureDialogOnUi();
                        granted.set(true);
                        latch.countDown();
                    })
                    .setNegativeButton("Deny", (d, w) -> {
                        sessionApproved = false;
                        granted.set(false);
                        latch.countDown();
                    })
                    .show();
        });
        try {
            latch.await(120, TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        return granted.get();
    }

    private void ensureDialogOnUi() {
        if (dialog != null && dialog.isShowing() && controlledView != null) return;

        LinearLayout root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#070b10"));

        LinearLayout bar = new LinearLayout(activity);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.parseColor("#0d141d"));
        int pad = dp(10);
        bar.setPadding(pad, pad, pad, pad);

        TextView badge = new TextView(activity);
        badge.setText("● AGENT");
        badge.setTextColor(Color.parseColor("#3ddc97"));
        badge.setTextSize(12);
        badge.setPadding(0, 0, dp(8), 0);

        urlLabel = new TextView(activity);
        urlLabel.setText(currentUrl);
        urlLabel.setTextColor(Color.parseColor("#e8eef6"));
        urlLabel.setTextSize(12);
        urlLabel.setSingleLine(true);
        LinearLayout.LayoutParams urlLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        urlLabel.setLayoutParams(urlLp);

        Button stopBtn = new Button(activity);
        stopBtn.setText("Stop");
        stopBtn.setTextColor(Color.WHITE);
        stopBtn.setBackgroundColor(Color.parseColor("#c62828"));
        stopBtn.setOnClickListener(v -> stop());

        bar.addView(badge);
        bar.addView(urlLabel);
        bar.addView(stopBtn);

        controlledView = new WebView(activity);
        WebSettings ws = controlledView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(false);
        ws.setDatabaseEnabled(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ws.setSafeBrowsingEnabled(true);
        }
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        ws.setJavaScriptCanOpenWindowsAutomatically(false);
        ws.setSupportMultipleWindows(false);
        // Deliberately do NOT attach PDLNative to this WebView.

        controlledView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri == null) return true;
                String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.US);
                if (!"http".equals(scheme) && !"https".equals(scheme) && !"about".equals(scheme)) {
                    return true;
                }
                currentUrl = uri.toString();
                if (urlLabel != null) urlLabel.setText(currentUrl);
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null) {
                    currentUrl = url;
                    if (urlLabel != null) urlLabel.setText(url);
                }
            }
        });

        LinearLayout.LayoutParams webLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(controlledView, webLp);

        dialog = new Dialog(activity, android.R.style.Theme_DeviceDefault_NoActionBar);
        dialog.setContentView(root);
        dialog.setCancelable(false);
        dialog.show();
    }

    private JSONObject navigate(String rawUrl, boolean requestDangerousApproval) throws Exception {
        JSONObject out = new JSONObject();
        String url = rawUrl == null ? "" : rawUrl.trim();
        if (url.isEmpty()) {
            out.put("ok", false);
            out.put("error", "Empty URL");
            return out;
        }
        Uri parsed = Uri.parse(url);
        String scheme = parsed.getScheme() == null ? "" : parsed.getScheme().toLowerCase(Locale.US);
        boolean dangerous = "file".equals(scheme) || "javascript".equals(scheme) || "data".equals(scheme) || "vbscript".equals(scheme);
        if (dangerous) {
            out.put("ok", false);
            out.put("error", "Blocked URL scheme: " + scheme + "://");
            return out;
        }
        if (!"http".equals(scheme) && !"https".equals(scheme) && !"about".equals(scheme)) {
            out.put("ok", false);
            out.put("error", "Unsupported URL scheme: " + scheme);
            return out;
        }

        final AtomicBoolean approved = new AtomicBoolean(false);
        final CountDownLatch latch = new CountDownLatch(1);
        activity.runOnUiThread(() -> {
            if (stopped || activity.isFinishing()) {
                latch.countDown();
                return;
            }
            String msg = "Agent wants to navigate to:\n\n" + url;
            new AlertDialog.Builder(activity)
                    .setTitle("Navigate Browser?")
                    .setMessage(msg)
                    .setCancelable(false)
                    .setPositiveButton("Open URL", (d, w) -> {
                        if (controlledView == null) {
                            ensureDialogOnUi();
                        }
                        if (controlledView == null) {
                            approved.set(false);
                            latch.countDown();
                            return;
                        }
                        currentUrl = url;
                        if (urlLabel != null) urlLabel.setText(url);
                        controlledView.loadUrl(url);
                        approved.set(true);
                        latch.countDown();
                    })
                    .setNegativeButton("Block", (d, w) -> {
                        approved.set(false);
                        latch.countDown();
                    })
                    .show();
        });
        latch.await(120, TimeUnit.SECONDS);
        out.put("ok", approved.get());
        out.put("url", url);
        if (!approved.get()) out.put("error", "Navigation cancelled by user");
        return out;
    }

    private JSONObject screenshot() throws Exception {
        final JSONObject out = new JSONObject();
        final CountDownLatch latch = new CountDownLatch(1);
        activity.runOnUiThread(() -> {
            try {
                if (controlledView == null || stopped) {
                    out.put("ok", false);
                    out.put("error", "Browser is not active");
                } else {
                    int w = Math.max(1, controlledView.getWidth());
                    int h = Math.max(1, controlledView.getHeight());
                    Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                    Canvas canvas = new Canvas(bmp);
                    controlledView.draw(canvas);
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    bmp.compress(Bitmap.CompressFormat.PNG, 90, baos);
                    bmp.recycle();
                    out.put("ok", true);
                    out.put("mimeType", "image/png");
                    out.put("width", w);
                    out.put("height", h);
                    out.put("base64", Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP));
                }
            } catch (Exception e) {
                try {
                    out.put("ok", false);
                    out.put("error", e.getMessage());
                } catch (Exception ignored) { }
            } finally {
                latch.countDown();
            }
        });
        latch.await(15, TimeUnit.SECONDS);
        return out;
    }

    private JSONObject evalControlledJs(String scriptBody) throws Exception {
        final JSONObject out = new JSONObject();
        final AtomicReference<String> rawRef = new AtomicReference<>("");
        final CountDownLatch latch = new CountDownLatch(1);
        activity.runOnUiThread(() -> {
            if (controlledView == null || stopped) {
                latch.countDown();
                return;
            }
            controlledView.evaluateJavascript(scriptBody, value -> {
                rawRef.set(value == null ? "null" : value);
                latch.countDown();
            });
        });
        latch.await(10, TimeUnit.SECONDS);
        if (stopped) {
            out.put("ok", false);
            out.put("error", "Browser session stopped");
            return out;
        }
        String raw = rawRef.get();
        if (raw.startsWith("\"") && raw.endsWith("\"")) {
            String unquoted = new JSONObject("{\"v\":" + raw + "}").optString("v", "");
            return new JSONObject(unquoted);
        }
        return new JSONObject(raw);
    }

    private JSONObject click(String selector) throws Exception {
        String js = "(function(){var el=document.querySelector(" + JSONObject.quote(selector) + ");"
                + "if(!el)return JSON.stringify({ok:false,error:'Element not found'});"
                + "el.click();return JSON.stringify({ok:true});})()";
        return evalControlledJs(js);
    }

    private JSONObject type(String selector, String text) throws Exception {
        String js = "(function(){var el=document.querySelector(" + JSONObject.quote(selector) + ");"
                + "if(!el)return JSON.stringify({ok:false,error:'Element not found'});"
                + "el.focus();el.value=" + JSONObject.quote(text) + ";"
                + "el.dispatchEvent(new Event('input',{bubbles:true}));"
                + "el.dispatchEvent(new Event('change',{bubbles:true}));"
                + "return JSON.stringify({ok:true});})()";
        return evalControlledJs(js);
    }

    private JSONObject readText(String selector) throws Exception {
        String js = "(function(){var el=" + (selector == null || selector.isEmpty()
                ? "document.body"
                : "document.querySelector(" + JSONObject.quote(selector) + ")") + ";"
                + "if(!el)return JSON.stringify({ok:false,error:'Element not found'});"
                + "return JSON.stringify({ok:true,text:(el.innerText||el.textContent||''),url:location.href});})()";
        return evalControlledJs(js);
    }

    private JSONObject waitFor(String selector, long timeoutMs) throws Exception {
        long deadline = System.currentTimeMillis() + Math.max(200L, Math.min(timeoutMs, 30000L));
        String js = "(function(){return JSON.stringify({ok:!!document.querySelector(" + JSONObject.quote(selector) + ")});})()";
        while (!stopped && System.currentTimeMillis() < deadline) {
            JSONObject res = evalControlledJs(js);
            if (res.optBoolean("ok", false)) {
                return res;
            }
            Thread.sleep(150);
        }
        JSONObject out = new JSONObject();
        out.put("ok", false);
        out.put("error", stopped ? "Stopped by user" : "Timed out waiting for " + selector);
        return out;
    }

    private JSONObject back() throws Exception {
        final JSONObject out = new JSONObject();
        final CountDownLatch latch = new CountDownLatch(1);
        activity.runOnUiThread(() -> {
            try {
                if (controlledView != null && controlledView.canGoBack()) {
                    controlledView.goBack();
                    out.put("ok", true);
                } else {
                    out.put("ok", false);
                    out.put("error", "No back history");
                }
            } catch (Exception ignored) { }
            latch.countDown();
        });
        latch.await(5, TimeUnit.SECONDS);
        return out;
    }

    private void stop() {
        stopped = true;
        sessionApproved = false;
        allowDangerousOnce = false;
        activity.runOnUiThread(() -> {
            if (controlledView != null) {
                try {
                    controlledView.stopLoading();
                    controlledView.loadUrl("about:blank");
                } catch (Exception ignored) { }
                try { controlledView.destroy(); } catch (Exception ignored) { }
                controlledView = null;
            }
            if (dialog != null) {
                try { dialog.dismiss(); } catch (Exception ignored) { }
                dialog = null;
            }
            urlLabel = null;
        });
    }

    void close() {
        stop();
    }

    private int dp(int v) {
        return Math.round(v * activity.getResources().getDisplayMetrics().density);
    }
}
