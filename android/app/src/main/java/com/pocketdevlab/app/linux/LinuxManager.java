package com.pocketdevlab.app.linux;

import android.content.Context;
import android.util.Base64;
import android.util.Log;

import com.pocketdevlab.app.MobileOptimizationService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.regex.Pattern;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Coordinates the bundled Linux runtime, the interactive PTY and the
 * non-interactive command runner used by agent features.
 */
public final class LinuxManager {

    private static final String TAG = "PdlLinuxManager";
    private static final int MAX_COMMAND_BYTES = 1024 * 1024;
    private static final int MAX_WORKSPACE_BYTES = 24 * 1024 * 1024;

    private final Context context;
    private final EventSink sink;
    private final LinuxInstaller installer;
    private final LinuxSession session;

    private final ExecutorService io = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "pdl-linux-io");
        t.setDaemon(true);
        return t;
    });
    private final ExecutorService commands = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "pdl-linux-cmd");
        t.setDaemon(true);
        return t;
    });

    private final AtomicBoolean installing = new AtomicBoolean(false);
    private final AtomicBoolean starting = new AtomicBoolean(false);
    private final ConcurrentHashMap<String, Process> activeStreams = new ConcurrentHashMap<>();
    private volatile String projectId;
    private volatile Process localProxyProcess;
    private volatile int localProxyPort = 8787;
    private volatile String localProxyError = "";

    // Terminal bridge (standalone Node server inside PRoot)
    private volatile Process localTerminalBridgeProcess;
    private volatile int localTerminalBridgePort = 8787;
    private volatile String localTerminalBridgeError = "";

    public LinuxManager(Context context, EventSink sink) {
        this.context = context.getApplicationContext();
        MobileOptimizationService.init(this.context);
        this.sink = sink;
        this.installer = new LinuxInstaller(this.context);
        this.session = new LinuxSession(this.context, installer, sink);
        io.execute(() -> {
            try {
                installer.ensureTools();
            } catch (IOException e) {
                Log.w(TAG, "Terminal tools are not ready yet", e);
            }
        });
    }

    LinuxInstaller cliInstaller() {
        return installer;
    }

    String cliProjectId() {
        return projectId;
    }

    public String statusJson() {
        JSONObject json;
        try {
            json = installer.statusJson();
            json.put("installing", installing.get());
            json.put("running", session.isRunning());
            json.put("projectId", projectId == null ? "" : projectId);
        } catch (Exception e) {
            json = new JSONObject();
            try {
                json.put("available", true);
                json.put("installed", false);
                json.put("error", e.getMessage());
            } catch (Exception ignored) { }
        }
        return json.toString();
    }

    public void setProject(String requestedProjectId) {
        projectId = requestedProjectId == null || requestedProjectId.isEmpty()
                ? null : requestedProjectId;
    }

    public void install(String requestId) {
        if (!installing.compareAndSet(false, true)) {
            emitError("install-error", requestId, "An installation is already running");
            return;
        }
        io.execute(() -> {
            try {
                installer.install((percent, message) -> {
                    JSONObject payload = new JSONObject();
                    try {
                        payload.put("id", requestId);
                        payload.put("percent", percent);
                        payload.put("message", message);
                    } catch (Exception ignored) { }
                    sink.emit("install-progress", payload);
                });
                installing.set(false);
                JSONObject done = new JSONObject(statusJson());
                done.put("id", requestId);
                sink.emit("install-done", done);
            } catch (Throwable e) {
                installing.set(false);
                Log.e(TAG, "Linux install failed", e);
                emitError("install-error", requestId, friendly(e));
            }
        });
    }

    public void reset(String requestId) {
        if (!installing.compareAndSet(false, true)) {
            emitError("install-error", requestId, "An installation is already running");
            return;
        }
        io.execute(() -> {
            try {
                session.stop();
                installer.deleteRuntime();
                installer.install((percent, message) -> {
                    JSONObject payload = new JSONObject();
                    try {
                        payload.put("id", requestId);
                        payload.put("percent", percent);
                        payload.put("message", message);
                    } catch (Exception ignored) { }
                    sink.emit("install-progress", payload);
                });
                installing.set(false);
                JSONObject done = new JSONObject(statusJson());
                done.put("id", requestId);
                sink.emit("install-done", done);
            } catch (Throwable e) {
                installing.set(false);
                Log.e(TAG, "Linux reset failed", e);
                emitError("install-error", requestId, friendly(e));
            }
        });
    }

    public void start(final int cols, final int rows) {
        if (installing.get()) {
            emitError("term-error", null, "The Linux runtime is still installing");
            return;
        }
        if (!starting.compareAndSet(false, true)) return;
        io.execute(() -> {
            try {
                if (!installer.isInstalled()) {
                    emitError("term-error", null, "Install the Linux runtime first");
                    return;
                }
                installer.writeResolvConf();
                File workspace = null;
                if (projectId != null && !projectId.isEmpty()) {
                    workspace = installer.workspaceFor(projectId);
                }
                session.start(cols, rows, workspace);
            } catch (Throwable e) {
                Log.e(TAG, "Linux session failed", e);
                emitError("term-error", null, friendly(e));
            } finally {
                starting.set(false);
            }
        });
    }

    public void write(String base64) {
        session.writeBase64(base64);
    }

    public void resize(int cols, int rows) {
        session.resize(cols, rows);
    }

    public void stop() {
        io.execute(session::stop);
    }

    public void shutdown() {
        stopLocalProxy();
        for (Process p : activeStreams.values()) {
            try { p.destroyForcibly(); } catch (Exception ignored) { }
        }
        activeStreams.clear();
        session.stop();
        io.shutdownNow();
        commands.shutdownNow();
    }

    /* ---------------- local OpenAI-compatible proxy (server/proxy.mjs) ---------------- */

    /**
     * Writes the bundled server/proxy.mjs into the Ubuntu rootfs and starts it
     * with the bundled Node 18 inside PRoot. The server itself enforces
     * loopback-only binding and Bearer-token auth; approval is requested by
     * MainActivity before this method is called.
     */
    public synchronized String startLocalProxy(String token, int port, String baseUrl) {
        JSONObject out = new JSONObject();
        try {
            if (token == null || !token.matches("[A-Za-z0-9_-]{16,128}")) {
                throw new IOException("Invalid proxy token");
            }
            if (port < 1024 || port > 65535) {
                throw new IOException("Proxy port must be between 1024 and 65535");
            }
            String base = baseUrl == null || baseUrl.trim().isEmpty()
                    ? "http://127.0.0.1:8080/v1"
                    : baseUrl.trim();
            if (!isAllowedProxyBaseUrl(base)) {
                throw new IOException("Proxy base URL must be loopback HTTP or HTTPS");
            }
            if (!installer.isInstalled()) {
                throw new IOException("Install the Ubuntu runtime first");
            }
            stopLocalProxyLocked();
            installer.writeResolvConf();
            File proxyDir = new File(installer.getRootfs(), "root/.quantum-lab");
            writeBytes(new File(proxyDir, "proxy.mjs"), readAsset("server/proxy.mjs"));

            List<String> cmd = new ArrayList<>();
            for (String part : LinuxSession.prootPrefix(installer, "/root")) cmd.add(part);
            cmd.add("/usr/bin/env");
            cmd.add("-i");
            cmd.add("HOME=/root");
            cmd.add("LANG=C.UTF-8");
            cmd.add("LC_ALL=C.UTF-8");
            cmd.add("PATH=/root/.npm-global/bin:/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin");
            cmd.add("PROXY_TOKEN=" + token);
            cmd.add("PROXY_PORT=" + port);
            cmd.add("PROXY_BASE_URL=" + base);
            cmd.add("/usr/bin/node");
            cmd.add("/root/.quantum-lab/proxy.mjs");

            ProcessBuilder builder = new ProcessBuilder(cmd);
            builder.redirectErrorStream(true);
            File tmp = installer.getTmpDir();
            if (tmp.isDirectory()) builder.directory(tmp);
            LinuxSession.applyProotEnvironment(builder, installer);
            final Process process = builder.start();
            localProxyProcess = process;
            localProxyPort = port;
            localProxyError = "";

            Thread drain = new Thread(() -> {
                try (InputStream in = process.getInputStream()) {
                    byte[] buffer = new byte[4096];
                    while (in.read(buffer) != -1) { /* keep output pipe drained */ }
                } catch (IOException ignored) { }
            }, "pdl-proxy-log");
            drain.setDaemon(true);
            drain.start();

            Thread watcher = new Thread(() -> {
                int code = -1;
                try {
                    code = process.waitFor();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                if (localProxyProcess == process) {
                    localProxyProcess = null;
                    localProxyError = "Proxy exited with code " + code;
                    emitProxyStatus();
                }
            }, "pdl-proxy-exit");
            watcher.setDaemon(true);
            watcher.start();
            emitProxyStatus();

            out.put("ok", true);
            out.put("running", true);
            out.put("host", "127.0.0.1");
            out.put("port", port);
            return out.toString();
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("running", false);
                out.put("error", friendly(e));
            } catch (Exception ignored) { }
            return out.toString();
        }
    }

    public synchronized String stopLocalProxy() {
        JSONObject out = new JSONObject();
        try {
            stopLocalProxyLocked();
            emitProxyStatus();
            out.put("ok", true);
            out.put("running", false);
            out.put("host", "127.0.0.1");
            out.put("port", localProxyPort);
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", friendly(e));
            } catch (Exception ignored) { }
        }
        return out.toString();
    }

    public synchronized String localProxyStatus() {
        JSONObject out = new JSONObject();
        try {
            Process p = localProxyProcess;
            boolean alive = p != null && p.isAlive();
            out.put("ok", true);
            out.put("running", alive);
            out.put("host", "127.0.0.1");
            out.put("port", localProxyPort);
            if (localProxyError != null && !localProxyError.isEmpty()) {
                out.put("error", localProxyError);
            }
        } catch (Exception e) {
            try { out.put("ok", false); out.put("running", false); } catch (Exception ignored) { }
        }
        return out.toString();
    }

    private void stopLocalProxyLocked() {
        Process p = localProxyProcess;
        localProxyProcess = null;
        if (p != null) terminateProcess(p);
        localProxyError = "";
    }

    private void emitProxyStatus() {
        JSONObject payload = new JSONObject();
        try {
            Process p = localProxyProcess;
            payload.put("running", p != null && p.isAlive());
            payload.put("host", "127.0.0.1");
            payload.put("port", localProxyPort);
            if (localProxyError != null && !localProxyError.isEmpty()) payload.put("error", localProxyError);
        } catch (Exception ignored) { }
        sink.emit("proxy-status", payload);
    }

    /* --------------------------- terminal bridge --------------------------- */

    /**
     * Starts the bundled terminal-server.mjs inside PRoot with the given
     * token and port.  Writes the asset from the APK into
     * /root/.quantum-lab/terminal-server.mjs first.
     * Environment set:
     *   PDL_TERM_TOKEN <token>
     *   PDL_TERM_PORT  <port>
     *   PDL_TERM_HOST  127.0.0.1
     *   PDL_TERM_ROOT  <workspacePath> or /root
     * Emits "terminal-bridge-status" via the EventSink.
     */
    public synchronized String startLocalTerminalBridge(String token, int port, String workspacePath) {
        JSONObject out = new JSONObject();
        try {
            if (token == null || token.trim().isEmpty()) {
                throw new IOException("Terminal bridge token is required");
            }
            if (port < 1024 || port > 65535) {
                throw new IOException("Port must be between 1024 and 65535");
            }
            if (!installer.isInstalled()) {
                throw new IOException("Install the Ubuntu runtime first");
            }
            if (localTerminalBridgeProcess != null && localTerminalBridgeProcess.isAlive()) {
                terminateProcess(localTerminalBridgeProcess);
            }
            localTerminalBridgeProcess = null;
            localTerminalBridgeError = "";

            // Write the bundled terminal-server.mjs into the PRoot rootfs
            String assetName = "server/terminal-server.mjs";
            String targetDir = "root/.quantum-lab";
            File proxyDir = new File(installer.getRootfs(), targetDir);
            if (!proxyDir.mkdirs() && !proxyDir.exists()) {
                throw new IOException("Could not create " + targetDir + " directory in rootfs");
            }
            File serverFile = new File(proxyDir, "terminal-server.mjs");
            // Copy asset from APK
            try (InputStream in = context.getAssets().open(assetName)) {
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) != -1) baos.write(buf, 0, n);
                try (FileOutputStream fos = new FileOutputStream(serverFile)) {
                    fos.write(baos.toByteArray());
                }
            } catch (IOException e) {
                throw new IOException("Failed to copy terminal-server.mjs from assets: " + e.getMessage());
            }

            // Determine workspace root: use provided path or fall back to /root
            String rootPath;
            if (workspacePath != null && !workspacePath.trim().isEmpty()) {
                rootPath = workspacePath.trim();
            } else {
                rootPath = "/root";
            }
            // Ensure the directory exists inside the PRoot rootfs
            File rootDir = new File(installer.getRootfs(), rootPath.replaceFirst("^/+", ""));
            if (!rootDir.exists() && !rootDir.mkdirs()) {
                throw new IOException("Could not create workspace root: " + rootPath);
            }

            List<String> cmd = new ArrayList<>();
            for (String part : LinuxSession.prootPrefix(installer, "/root")) cmd.add(part);
            cmd.add("/usr/bin/env");
            cmd.add("-i");
            cmd.add("HOME=/root");
            cmd.add("LANG=C.UTF-8");
            cmd.add("LC_ALL=C.UTF-8");
            cmd.add("PDL_TERM_TOKEN=" + token);
            cmd.add("PDL_TERM_PORT=" + port);
            cmd.add("PDL_TERM_HOST=127.0.0.1");
            cmd.add("PDL_TERM_ROOT=" + rootPath);
            cmd.add("/usr/bin/node");
            cmd.add("/root/.quantum-lab/terminal-server.mjs");

            ProcessBuilder builder = new ProcessBuilder(cmd);
            builder.redirectErrorStream(true);
            File tmp = installer.getTmpDir();
            if (tmp.isDirectory()) builder.directory(tmp);
            LinuxSession.applyProotEnvironment(builder, installer);
            final Process process = builder.start();

            localTerminalBridgeProcess = process;
            localTerminalBridgePort = port;

            // Drain output thread
            Thread drain = new Thread(() -> {
                try (InputStream in = process.getInputStream()) {
                    byte[] buffer = new byte[4096];
                    while (in.read(buffer) != -1) { /* drain */ }
                } catch (IOException ignored) { }
            }, "pdl-termbridge-log");
            drain.setDaemon(true);
            drain.start();

            // Watchdog for process exit
            Thread watcher = new Thread(() -> {
                int code = -1;
                try {
                    code = process.waitFor();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                if (localTerminalBridgeProcess == process) {
                    localTerminalBridgeProcess = null;
                    if (code != 0 && (localTerminalBridgeError == null || localTerminalBridgeError.isEmpty())) {
                        localTerminalBridgeError = "Terminal bridge exited with code " + code;
                    }
                    emitTerminalBridgeStatus();
                }
            }, "pdl-termbridge-exit");
            watcher.setDaemon(true);
            watcher.start();

            emitTerminalBridgeStatus();
            out.put("ok", true);
            out.put("running", true);
            out.put("host", "127.0.0.1");
            out.put("port", port);
        } catch (Exception e) {
            String msg = friendly(e);
            localTerminalBridgeError = msg;
            try {
                out.put("ok", false);
                out.put("running", false);
                out.put("error", msg);
            } catch (Exception ignored) { }
        }
        return out.toString();
    }

    public synchronized String stopLocalTerminalBridge() {
        JSONObject out = new JSONObject();
        try {
            Process p = localTerminalBridgeProcess;
            if (p != null) {
                terminateProcess(p);
                localTerminalBridgeProcess = null;
            }
            localTerminalBridgeProcess = null;
            localTerminalBridgePort = 8787; // reset to default
            localTerminalBridgeError = "";
            emitTerminalBridgeStatus();
            out.put("ok", true);
            out.put("running", false);
            out.put("host", "127.0.0.1");
            out.put("port", localTerminalBridgePort);
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", friendly(e));
            } catch (Exception ignored) { }
        }
        return out.toString();
    }

    public synchronized String localTerminalBridgeStatus() {
        JSONObject out = new JSONObject();
        try {
            Process p = localTerminalBridgeProcess;
            boolean alive = p != null && p.isAlive();
            out.put("ok", true);
            out.put("running", alive);
            out.put("host", "127.0.0.1");
            out.put("port", localTerminalBridgePort);
            if (localTerminalBridgeError != null && !localTerminalBridgeError.isEmpty()) {
                out.put("error", localTerminalBridgeError);
            }
        } catch (Exception e) {
            try { out.put("ok", false); out.put("running", false); } catch (Exception ignored) { }
        }
        return out.toString();
    }

    private void emitTerminalBridgeStatus() {
        JSONObject payload = new JSONObject();
        try {
            Process p = localTerminalBridgeProcess;
            payload.put("running", p != null && p.isAlive());
            payload.put("host", "127.0.0.1");
            payload.put("port", localTerminalBridgePort);
            if (localTerminalBridgeError != null && !localTerminalBridgeError.isEmpty()) payload.put("error", localTerminalBridgeError);
        } catch (Exception ignored) { }
        sink.emit("terminal-bridge-status", payload);
    }

    private static void terminateProcess(Process process) {
        if (process == null) return;
        try { process.destroy(); } catch (Exception ignored) { }
        long deadline = System.currentTimeMillis() + 1500L;
        while (System.currentTimeMillis() < deadline) {
            try {
                process.exitValue();
                return;
            } catch (IllegalThreadStateException alive) {
                try { Thread.sleep(40L); } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
        try { process.destroyForcibly(); } catch (Exception ignored) { }
    }

    private static boolean isAllowedProxyBaseUrl(String value) {
        if (value == null || value.length() < 8 || value.length() > 512) return false;
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '\0' || c == '\n' || c == '\r' || c == ' ' || c == '\t' || c == '"' || c == '\'') {
                return false;
            }
        }
        return value.startsWith("http://127.0.0.1")
                || value.startsWith("http://localhost")
                || value.startsWith("https://");
    }

    private byte[] readAsset(String assetName) throws IOException {
        try (InputStream in = context.getAssets().open(assetName)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int read;
            while ((read = in.read(buffer)) != -1) {
                if (out.size() + read > 512 * 1024) throw new IOException("Proxy asset is too large");
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        }
    }

    private static void writeBytes(File file, byte[] data) throws IOException {
        File parent = file.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
            throw new IOException("Could not create proxy directory");
        }
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(data);
        }
    }

    public String getDevEnvironmentStatus() {
        JSONObject json = new JSONObject();
        try {
            boolean installed = installer.isInstalled();
            json.put("available", true);
            json.put("linuxInstalled", installed);
            json.put("installing", installing.get());
            if (!installed) {
                return json.toString();
            }
            File rootfs = installer.getRootfs();
            json.put("git", hasAnyFile(rootfs, "usr/bin/git", "usr/local/bin/git"));
            json.put("gh", hasAnyFile(rootfs, "usr/bin/gh", "usr/local/bin/gh"));
            json.put("ghAuthed", hasNonEmptyFile(rootfs, "root/.config/gh/hosts.yml"));
            json.put("node", hasAnyFile(rootfs, "root/.local/bin/node", "usr/local/bin/node", "usr/bin/node"));
            json.put("python3", hasAnyFile(rootfs, "usr/local/bin/python3", "usr/bin/python3"));
            json.put("geminiCli", hasAnyFile(rootfs, "usr/local/bin/gemini", "root/.npm-global/bin/gemini", "usr/bin/gemini"));
            json.put("geminiAuthed", hasGeminiAuth(rootfs));
            json.put("codexCli", hasAnyFile(rootfs, "usr/local/bin/codex", "root/.npm-global/bin/codex", "usr/bin/codex"));
            json.put("codexAuthed", hasCodexAuth(rootfs));
            json.put("claudeCli", hasAnyFile(rootfs, "usr/local/bin/claude", "root/.npm-global/bin/claude", "root/.local/bin/claude"));
            json.put("claudeAuthed", hasClaudeAuth(rootfs));
            json.put("opencodeCli", hasAnyFile(rootfs, "usr/local/bin/opencode", "root/.npm-global/bin/opencode", "root/.opencode/bin/opencode"));
            json.put("agyCli", hasAnyFile(rootfs, "usr/local/bin/agy", "root/.local/bin/agy", "root/.npm-global/bin/agy"));
            json.put("agyAuthed", hasAgyAuth(rootfs));
            json.put("cliAccounts", collectCliAccounts(rootfs));
        } catch (Exception e) {
            try { json.put("error", friendly(e)); } catch (Exception ignored) { }
        }
        return json.toString();
    }

    private static JSONObject collectCliAccounts(File rootfs) {
        JSONObject out = new JSONObject();
        try {
            JSONObject claudeRoot = readSafeJsonFile(new File(rootfs, "root/.claude.json"));
            JSONObject claudeCreds = readSafeJsonFile(new File(rootfs, "root/.claude/.credentials.json"));
            JSONObject claudeMeta = new JSONObject();
            String claudeEmail = firstNonEmpty(
                    claudeRoot != null && claudeRoot.optJSONObject("oauthAccount") != null
                            ? claudeRoot.optJSONObject("oauthAccount").optString("emailAddress", "")
                            : "",
                    claudeRoot != null ? claudeRoot.optString("email", "") : ""
            );
            String claudePlan = firstNonEmpty(
                    claudeCreds != null && claudeCreds.optJSONObject("claudeAiOauth") != null
                            ? claudeCreds.optJSONObject("claudeAiOauth").optString("subscriptionType", "")
                            : "",
                    claudeRoot != null && claudeRoot.optJSONObject("oauthAccount") != null
                            ? claudeRoot.optJSONObject("oauthAccount").optString("billingType", "")
                            : ""
            );
            if (!claudeEmail.isEmpty()) claudeMeta.put("email", claudeEmail);
            if (!claudePlan.isEmpty()) claudeMeta.put("plan", claudePlan);
            if (claudeMeta.length() > 0) out.put("claude-cli", claudeMeta);

            JSONObject agyMeta = extractDisplayAccount(
                    readSafeJsonFile(new File(rootfs, "root/.gemini/antigravity-cli/antigravity-oauth-token")),
                    readSafeJsonFile(new File(rootfs, "root/.antigravity/auth.json")),
                    readSafeJsonFile(new File(rootfs, "root/.antigravity/oauth_creds.json")),
                    readSafeJsonFile(new File(rootfs, "root/.config/agy/auth.json")),
                    readSafeJsonFile(new File(rootfs, "root/.agy/auth.json"))
            );
            if (agyMeta.length() > 0) out.put("agy-cli", agyMeta);

            JSONObject codexMeta = extractDisplayAccount(
                    readSafeJsonFile(new File(rootfs, "root/.codex/auth.json"))
            );
            if (codexMeta.length() > 0) out.put("codex-cli", codexMeta);

            JSONObject opencodeMeta = extractDisplayAccount(
                    readSafeJsonFile(new File(rootfs, "root/.local/share/opencode/auth.json"))
            );
            if (opencodeMeta.length() > 0) out.put("opencode-cli", opencodeMeta);

            JSONObject geminiAcc = readSafeJsonFile(new File(rootfs, "root/.gemini/google_accounts.json"));
            if (geminiAcc != null) {
                String active = geminiAcc.optString("active", "").trim();
                if (!active.isEmpty()) {
                    JSONObject geminiMeta = new JSONObject();
                    geminiMeta.put("email", active);
                    out.put("gemini-cli", geminiMeta);
                }
            }
        } catch (Exception ignored) { }
        return out;
    }

    private static JSONObject extractDisplayAccount(JSONObject... sources) throws org.json.JSONException {
        JSONObject meta = new JSONObject();
        String email = "";
        String plan = "";
        for (JSONObject src : sources) {
            if (src == null) continue;
            if (email.isEmpty()) {
                email = firstNonEmpty(
                        src.optString("email", ""),
                        src.optString("account", ""),
                        src.optString("userEmail", "")
                );
            }
            if (plan.isEmpty()) {
                plan = firstNonEmpty(
                        src.optString("plan", ""),
                        src.optString("plan_type", ""),
                        src.optString("quota", ""),
                        src.optString("tier", "")
                );
            }
        }
        if (!email.isEmpty()) meta.put("email", email);
        if (!plan.isEmpty()) meta.put("plan", plan);
        return meta;
    }

    private static JSONObject readSafeJsonFile(File file) {
        if (file == null || !file.isFile() || file.length() <= 2 || file.length() > 256 * 1024) {
            return null;
        }
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[(int) file.length()];
            int total = 0;
            while (total < buf.length) {
                int r = in.read(buf, total, buf.length - total);
                if (r < 0) break;
                total += r;
            }
            String text = new String(buf, 0, total, "UTF-8").trim();
            if (!text.startsWith("{")) return null;
            return new JSONObject(text);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String firstNonEmpty(String... values) {
        for (String v : values) {
            if (v != null) {
                String clean = v.trim();
                if (!clean.isEmpty() && !"null".equalsIgnoreCase(clean)) return clean;
            }
        }
        return "";
    }

    private static boolean hasAnyFile(File rootfs, String... relPaths) {
        for (String rel : relPaths) {
            File f = new File(rootfs, rel);
            if (f.isFile()) return true;
        }
        return false;
    }

    private static boolean hasNonEmptyFile(File rootfs, String relPath) {
        File f = new File(rootfs, relPath);
        return f.isFile() && f.length() > 2;
    }

    private static String readSmallTextFile(File file, int maxBytes) {
        if (file == null || !file.isFile() || file.length() <= 0 || file.length() > maxBytes) return "";
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[(int) file.length()];
            int total = 0;
            while (total < buf.length) {
                int r = in.read(buf, total, buf.length - total);
                if (r < 0) break;
                total += r;
            }
            return new String(buf, 0, total, "UTF-8").trim();
        } catch (Exception ignored) {
            return "";
        }
    }

    private static JSONObject parseJsonText(String text) {
        if (text == null) return null;
        String trimmed = text.trim();
        if (!trimmed.startsWith("{") || trimmed.length() > 256 * 1024) return null;
        try {
            return new JSONObject(trimmed);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static boolean isUsableToken(String value) {
        if (value == null) return false;
        String clean = value.trim();
        if (clean.length() < 8) return false;
        if ("null".equalsIgnoreCase(clean) || "undefined".equalsIgnoreCase(clean)) return false;
        return true;
    }

    private static boolean hasAnyJsonToken(JSONObject obj, String... keys) {
        if (obj == null) return false;
        for (String key : keys) {
            if (obj.has(key) && isUsableToken(obj.optString(key, ""))) return true;
        }
        return false;
    }

    private static boolean hasGeminiAuth(File rootfs) {
        JSONObject creds = readSafeJsonFile(new File(rootfs, "root/.gemini/oauth_creds.json"));
        if (creds == null) return false;
        // google_accounts.json alone is only an account cache, never proof of a live token.
        return hasAnyJsonToken(creds, "access_token", "refresh_token");
    }

    private static boolean hasCodexAuth(File rootfs) {
        JSONObject auth = readSafeJsonFile(new File(rootfs, "root/.codex/auth.json"));
        if (auth == null) return false;
        if (hasAnyJsonToken(auth, "OPENAI_API_KEY", "api_key", "access_token", "id_token")) return true;
        JSONObject tokens = auth.optJSONObject("tokens");
        return hasAnyJsonToken(tokens, "access_token", "id_token", "refresh_token");
    }

    private static boolean hasClaudeAuth(File rootfs) {
        JSONObject creds = readSafeJsonFile(new File(rootfs, "root/.claude/.credentials.json"));
        if (creds == null) return false;
        JSONObject oauth = creds.optJSONObject("claudeAiOauth");
        if (oauth == null) return false;
        return isUsableToken(oauth.optString("accessToken", ""));
    }

    private static boolean hasAnyJsonTokenDeep(JSONObject obj, String... keys) {
        if (obj == null) return false;
        if (hasAnyJsonToken(obj, keys)) return true;
        Iterator<String> it = obj.keys();
        while (it.hasNext()) {
            Object value = obj.opt(it.next());
            if (value instanceof JSONObject && hasAnyJsonTokenDeep((JSONObject) value, keys)) return true;
        }
        return false;
    }

    private static boolean hasAgyAuth(File rootfs) {
        String tokenText = readSmallTextFile(new File(rootfs, "root/.gemini/antigravity-cli/antigravity-oauth-token"), 128 * 1024);
        if (!tokenText.isEmpty()) {
            if (tokenText.startsWith("{")) {
                JSONObject tokenJson = parseJsonText(tokenText);
                if (hasAnyJsonTokenDeep(tokenJson, "access_token", "refresh_token", "id_token", "token", "accessToken", "refreshToken")) {
                    return true;
                }
            } else if (tokenText.length() >= 20 && !tokenText.startsWith("Error") && !tokenText.contains("\"error\"")) {
                return true;
            }
        }
        String[] legacy = new String[] {
                "root/.antigravity/oauth_creds.json",
                "root/.antigravity/auth.json",
                "root/.config/agy/auth.json",
                "root/.agy/auth.json"
        };
        for (String rel : legacy) {
            JSONObject src = readSafeJsonFile(new File(rootfs, rel));
            if (hasAnyJsonToken(src, "access_token", "refresh_token", "id_token", "token", "accessToken", "refreshToken", "apiKey", "api_key")) {
                return true;
            }
        }
        return false;
    }

    public void cancelCommand(String requestId) {
        if (requestId == null) return;
        Process p = activeStreams.remove(requestId);
        if (p != null) {
            try { p.destroy(); } catch (Exception ignored) { }
        }
    }

    /** Writes text to a running streaming process stdin (interactive auth flows). */
    public boolean writeStreamStdin(String requestId, String text) {
        if (requestId == null || requestId.isEmpty() || text == null) return false;
        Process p = activeStreams.get(requestId);
        if (p == null) return false;
        try {
            java.io.OutputStream os = p.getOutputStream();
            os.write(text.getBytes(StandardCharsets.UTF_8));
            os.flush();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Closes stdin for a running streaming process (signals EOF). */
    public void closeStreamStdin(String requestId) {
        if (requestId == null || requestId.isEmpty()) return;
        Process p = activeStreams.get(requestId);
        if (p == null) return;
        try { p.getOutputStream().close(); } catch (Exception ignored) { }
    }

    /**
     * One-way sync of the active editor project into files/linux/workspace/<id>.
     * The guest sees it at /workspace. Build outputs and node_modules are kept.
     */
    public String syncWorkspace(String requestedProjectId, String filesJson) {
        JSONObject result = new JSONObject();
        File root = installer.workspaceFor(requestedProjectId);
        String rootCanonical;
        try {
            rootCanonical = root.getCanonicalPath();
        } catch (IOException e) {
            rootCanonical = root.getAbsolutePath();
        }
        int files = 0;
        long bytes = 0;
        try {
            JSONArray array = new JSONArray(filesJson == null || filesJson.isEmpty() ? "[]" : filesJson);
            for (int i = 0; i < array.length(); i++) {
                JSONObject entry = array.optJSONObject(i);
                if (entry == null) continue;
                String path = normalize(entry.optString("path", ""));
                if (path.isEmpty()) continue;
                File target = new File(root, path);
                String canonical = target.getCanonicalPath();
                if (!canonical.equals(rootCanonical)
                        && !canonical.startsWith(rootCanonical + File.separator)) {
                    continue;
                }
                if (entry.optBoolean("isDir", false)) {
                    //noinspection ResultOfMethodCallIgnored
                    target.mkdirs();
                    continue;
                }
                File parent = target.getParentFile();
                if (parent != null && !parent.isDirectory()) {
                    //noinspection ResultOfMethodCallIgnored
                    parent.mkdirs();
                }
                byte[] data;
                if ("base64".equalsIgnoreCase(entry.optString("encoding", "utf8"))) {
                    data = Base64.decode(entry.optString("content", ""), Base64.DEFAULT);
                } else {
                    data = entry.optString("content", "").getBytes(StandardCharsets.UTF_8);
                }
                if (bytes + data.length > MAX_WORKSPACE_BYTES) {
                    throw new IOException("Project is larger than 24 MB");
                }
                try (FileOutputStream out = new FileOutputStream(target)) {
                    out.write(data);
                }
                bytes += data.length;
                files += 1;
            }
            projectId = requestedProjectId;
            result.put("ok", true);
            result.put("files", files);
            result.put("bytes", bytes);
            result.put("dir", root.getAbsolutePath());
        } catch (Exception e) {
            try {
                result.put("ok", false);
                result.put("error", friendly(e));
            } catch (Exception ignored) { }
        }
        return result.toString();
    }

    /**
     * Non-interactive command for AI/agent use. Output is capped and returned
     * base64-encoded so binary-ish output survives the bridge intact.
     */
    public void runCommand(final String command, final String requestId) {
        if (command == null || command.trim().isEmpty()) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Empty command");
            return;
        }
        if (command.getBytes(StandardCharsets.UTF_8).length > 16 * 1024) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Command is too long");
            return;
        }
        if (!installer.isInstalled()) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Linux runtime is not installed");
            return;
        }
        commands.execute(() -> {
            long started = System.currentTimeMillis();
            Process process = null;
            boolean truncated = false;
            int code = -1;
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            try {
                installer.writeResolvConf();
                boolean useWorkspace = projectId != null && !projectId.isEmpty();
                String workDir = useWorkspace ? "/workspace" : "/root";
                List<String> cmd = new ArrayList<>();
                for (String part : LinuxSession.prootPrefix(installer, workDir)) cmd.add(part);
                if (useWorkspace) {
                    File workspace = installer.workspaceFor(projectId);
                    cmd.add("-b");
                    cmd.add(workspace.getAbsolutePath() + ":/workspace");
                }
                cmd.add("/usr/bin/env");
                cmd.add("-i");
                cmd.add("HOME=/root");
                cmd.add("TERM=dumb");
                cmd.add("LANG=C.UTF-8");
                cmd.add("LC_ALL=C.UTF-8");
                cmd.add("PATH=/root/.npm-global/bin:/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin");
                cmd.add("/bin/bash");
                cmd.add("-lc");
                cmd.add(command);

                ProcessBuilder builder = new ProcessBuilder(cmd);
                builder.redirectErrorStream(true);
                LinuxSession.applyProotEnvironment(builder, installer);
                process = builder.start();
                final Process runningProcess = process;
                Thread watchdog = new Thread(() -> {
                    try {
                        Thread.sleep(120_000);
                        runningProcess.destroy();
                    } catch (InterruptedException ignored) { }
                }, "pdl-linux-timeout");
                watchdog.setDaemon(true);
                watchdog.start();

                InputStream in = process.getInputStream();
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (output.size() + read > MAX_COMMAND_BYTES) {
                        int room = MAX_COMMAND_BYTES - output.size();
                        if (room > 0) output.write(buffer, 0, room);
                        truncated = true;
                        process.destroy();
                        break;
                    }
                    output.write(buffer, 0, read);
                }
                code = process.waitFor();
                watchdog.interrupt();
            } catch (Exception e) {
                try {
                    output.write(("\n[" + friendly(e) + "]\n").getBytes(StandardCharsets.UTF_8));
                } catch (IOException ignored) { }
            } finally {
                if (process != null) process.destroy();
            }
            emitCommandDone(requestId, code, output.toByteArray(), truncated,
                    System.currentTimeMillis() - started, null);
        });
    }

    /**
     * Streaming command runner for interactive-ish CLI logins, package installs,
     * and AI harness prompts (10-minute timeout, live cmd-chunk events).
     */
    public void runStreamCommand(final String command, final String requestId) {
        if (command == null || command.trim().isEmpty()) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Empty command");
            return;
        }
        if (command.getBytes(StandardCharsets.UTF_8).length > 32 * 1024) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Command is too long");
            return;
        }
        if (!installer.isInstalled()) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Linux runtime is not installed");
            return;
        }
        MobileOptimizationService.startWork("runStreamCommand:" + (requestId == null ? "-" : requestId));
        commands.execute(() -> {
            long started = System.currentTimeMillis();
            Process process = null;
            boolean truncated = false;
            int code = -1;
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            try {
                installer.writeResolvConf();
                boolean useWorkspace = projectId != null && !projectId.isEmpty();
                String workDir = useWorkspace ? "/workspace" : "/root";
                List<String> cmd = new ArrayList<>();
                for (String part : LinuxSession.prootPrefix(installer, workDir)) cmd.add(part);
                if (useWorkspace) {
                    File workspace = installer.workspaceFor(projectId);
                    cmd.add("-b");
                    cmd.add(workspace.getAbsolutePath() + ":/workspace");
                }
                cmd.add("/usr/bin/env");
                cmd.add("-i");
                cmd.add("HOME=/root");
                cmd.add("TERM=xterm-256color");
                cmd.add("LANG=C.UTF-8");
                cmd.add("LC_ALL=C.UTF-8");
                cmd.add("PATH=/root/.npm-global/bin:/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin");
                cmd.add("/bin/bash");
                cmd.add("-lc");
                cmd.add(command);

                ProcessBuilder builder = new ProcessBuilder(cmd);
                builder.redirectErrorStream(true);
                LinuxSession.applyProotEnvironment(builder, installer);
                process = builder.start();
                if (requestId != null) activeStreams.put(requestId, process);
                final Process runningProcess = process;
                Thread watchdog = new Thread(() -> {
                    try {
                        Thread.sleep(600_000L);
                        runningProcess.destroy();
                    } catch (InterruptedException ignored) { }
                }, "pdl-linux-stream-timeout");
                watchdog.setDaemon(true);
                watchdog.start();

                InputStream in = process.getInputStream();
                byte[] buffer = new byte[4096];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    String chunk = new String(buffer, 0, read, StandardCharsets.UTF_8);
                    JSONObject chunkPayload = new JSONObject();
                    try {
                        chunkPayload.put("id", requestId);
                        chunkPayload.put("text", chunk);
                    } catch (Exception ignored) { }
                    sink.emit("cmd-chunk", chunkPayload);

                    if (output.size() + read <= MAX_COMMAND_BYTES) {
                        output.write(buffer, 0, read);
                    } else if (!truncated) {
                        int room = MAX_COMMAND_BYTES - output.size();
                        if (room > 0) output.write(buffer, 0, room);
                        truncated = true;
                    }
                }
                code = process.waitFor();
                watchdog.interrupt();
            } catch (Exception e) {
                try {
                    output.write(("\n[" + friendly(e) + "]\n").getBytes(StandardCharsets.UTF_8));
                } catch (IOException ignored) { }
            } finally {
                if (requestId != null) activeStreams.remove(requestId);
                if (process != null) process.destroy();
                MobileOptimizationService.stopWork();
            }
            emitCommandDone(requestId, code, output.toByteArray(), truncated,
                    System.currentTimeMillis() - started, null);
        });
    }

    public void runArgvCommand(final String bin, final String argsJson, final String envJson,
                               final String stdinText, final String requestId) {
        runArgvInternal(false, bin, argsJson, envJson, stdinText, requestId);
    }

    public void runStreamArgv(final String bin, final String argsJson, final String envJson,
                              final String stdinText, final String requestId) {
        runArgvInternal(true, bin, argsJson, envJson, stdinText, requestId);
    }

    /**
     * Executes an explicit argv array directly through PRoot with no shell.
     * Prompt and user text stay single argv entries; stdin is only used when supplied.
     */
    private void runArgvInternal(final boolean streaming, final String bin, final String argsJson,
                                 final String envJson, final String stdinText, final String requestId) {
        final Pattern binRe = Pattern.compile("[A-Za-z0-9_./-]+");
        final Pattern envKeyRe = Pattern.compile("[A-Za-z_][A-Za-z0-9_]*");
        if (bin == null || bin.trim().isEmpty() || bin.startsWith("-") || !binRe.matcher(bin).matches()) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Invalid executable name");
            return;
        }
        if (argsJson != null && argsJson.getBytes(StandardCharsets.UTF_8).length > 512 * 1024) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Arguments are too long");
            return;
        }
        if (!installer.isInstalled()) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Linux runtime is not installed");
            return;
        }
        final List<String> extraArgs = new ArrayList<>();
        final List<String> extraEnv = new ArrayList<>();
        try {
            JSONArray parsedArgs = new JSONArray(argsJson == null || argsJson.isEmpty() ? "[]" : argsJson);
            for (int i = 0; i < parsedArgs.length(); i++) {
                Object raw = parsedArgs.get(i);
                if (!(raw instanceof String) || !isSafeArgvValue((String) raw)) {
                    emitCommandDone(requestId, -1, new byte[0], false, 0, "Invalid argument at index " + i);
                    return;
                }
                extraArgs.add((String) raw);
            }
            JSONObject parsedEnv = new JSONObject(envJson == null || envJson.isEmpty() ? "{}" : envJson);
            Iterator<String> envKeys = parsedEnv.keys();
            while (envKeys.hasNext()) {
                String key = envKeys.next();
                if (!envKeyRe.matcher(key).matches()
                        || key.equals("PATH") || key.equals("HOME")
                        || key.equals("LD_PRELOAD") || key.equals("LD_LIBRARY_PATH")
                        || key.startsWith("PROOT_")) {
                    emitCommandDone(requestId, -1, new byte[0], false, 0, "Invalid environment key: " + key);
                    return;
                }
                Object rawVal = parsedEnv.opt(key);
                if (!(rawVal instanceof String) || !isSafeEnvValue((String) rawVal)) {
                    emitCommandDone(requestId, -1, new byte[0], false, 0, "Invalid environment value for " + key);
                    return;
                }
                extraEnv.add(key + "=" + rawVal);
            }
        } catch (Exception parseError) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Malformed argv request");
            return;
        }
        if (stdinText != null && stdinText.getBytes(StandardCharsets.UTF_8).length > 512 * 1024) {
            emitCommandDone(requestId, -1, new byte[0], false, 0, "Standard input is too long");
            return;
        }

        if (streaming) {
            MobileOptimizationService.startWork("runStreamArgv:" + (requestId == null ? "-" : requestId));
        }
        commands.execute(() -> {
            long started = System.currentTimeMillis();
            Process process = null;
            boolean truncated = false;
            int code = -1;
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            try {
                installer.writeResolvConf();
                boolean useWorkspace = projectId != null && !projectId.isEmpty();
                String workDir = useWorkspace ? "/workspace" : "/root";
                List<String> cmd = new ArrayList<>();
                for (String part : LinuxSession.prootPrefix(installer, workDir)) cmd.add(part);
                if (useWorkspace) {
                    File workspace = installer.workspaceFor(projectId);
                    cmd.add("-b");
                    cmd.add(workspace.getAbsolutePath() + ":/workspace");
                }
                cmd.add("/usr/bin/env");
                cmd.add("-i");
                cmd.add("HOME=/root");
                cmd.add("TERM=" + (streaming ? "xterm-256color" : "dumb"));
                cmd.add("LANG=C.UTF-8");
                cmd.add("LC_ALL=C.UTF-8");
                cmd.add("PATH=/root/.npm-global/bin:/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin");
                cmd.addAll(extraEnv);
                cmd.add(bin.trim());
                cmd.addAll(extraArgs);

                ProcessBuilder builder = new ProcessBuilder(cmd);
                builder.redirectErrorStream(true);
                LinuxSession.applyProotEnvironment(builder, installer);
                process = builder.start();
                if (stdinText != null) {
                    try {
                        if (!stdinText.isEmpty()) {
                            process.getOutputStream().write(stdinText.getBytes(StandardCharsets.UTF_8));
                        }
                    } finally {
                        try { process.getOutputStream().close(); } catch (IOException ignored) { }
                    }
                }
                if (streaming && requestId != null) activeStreams.put(requestId, process);
                final Process runningProcess = process;
                Thread watchdog = new Thread(() -> {
                    try {
                        Thread.sleep(streaming ? 600_000L : 120_000L);
                        runningProcess.destroy();
                    } catch (InterruptedException ignored) { }
                }, "pdl-linux-argv-timeout");
                watchdog.setDaemon(true);
                watchdog.start();

                InputStream in = process.getInputStream();
                byte[] buffer = new byte[4096];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (streaming && requestId != null) {
                        String chunk = new String(buffer, 0, read, StandardCharsets.UTF_8);
                        JSONObject chunkPayload = new JSONObject();
                        try {
                            chunkPayload.put("id", requestId);
                            chunkPayload.put("text", chunk);
                        } catch (Exception ignored) { }
                        sink.emit("cmd-chunk", chunkPayload);
                    }
                    if (output.size() + read <= MAX_COMMAND_BYTES) {
                        output.write(buffer, 0, read);
                    } else if (!truncated) {
                        int room = MAX_COMMAND_BYTES - output.size();
                        if (room > 0) output.write(buffer, 0, room);
                        truncated = true;
                    }
                }
                code = process.waitFor();
                watchdog.interrupt();
            } catch (Exception e) {
                try {
                    output.write(("\n[" + friendly(e) + "]\n").getBytes(StandardCharsets.UTF_8));
                } catch (IOException ignored) { }
            } finally {
                if (streaming && requestId != null) activeStreams.remove(requestId);
                if (process != null) process.destroy();
                if (streaming) {
                    MobileOptimizationService.stopWork();
                }
            }
            emitCommandDone(requestId, code, output.toByteArray(), truncated,
                    System.currentTimeMillis() - started, null);
        });
    }

    private static boolean isSafeArgvValue(String value) {
        if (value == null) return false;
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '\0') return false;
            if (c != '\n' && c != '\r' && c != '\t' && ((c < 0x20) || c == 0x7f)) return false;
        }
        return true;
    }

    private static boolean isSafeEnvValue(String value) {
        if (value == null) return false;
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '\0' || c < 0x20 || c == 0x7f) return false;
        }
        return true;
    }

    private void emitCommandDone(String requestId, int code, byte[] output, boolean truncated,
                                 long millis, String error) {
        JSONObject payload = new JSONObject();
        try {
            payload.put("id", requestId);
            payload.put("code", code);
            payload.put("b64", Base64.encodeToString(output, Base64.NO_WRAP));
            payload.put("truncated", truncated);
            payload.put("ms", millis);
            if (error != null) payload.put("error", error);
        } catch (Exception ignored) { }
        sink.emit("cmd-done", payload);
    }

    private void emitError(String event, String requestId, String message) {
        JSONObject payload = new JSONObject();
        try {
            if (requestId != null) payload.put("id", requestId);
            payload.put("message", message == null ? "Unknown error" : message);
        } catch (Exception ignored) { }
        sink.emit(event, payload);
    }

    private static String friendly(Throwable error) {
        if (error == null) return "Unknown error";
        String message = error.getMessage();
        if (message == null || message.trim().isEmpty()) message = error.getClass().getSimpleName();
        if (message.length() > 280) message = message.substring(0, 280) + "…";
        return message;
    }

    private static String normalize(String raw) {
        String path = raw == null ? "" : raw.replace('\\', '/');
        while (path.startsWith("./")) path = path.substring(2);
        while (path.startsWith("/")) path = path.substring(1);
        if (path.isEmpty() || path.indexOf('\0') >= 0) return "";
        StringBuilder out = new StringBuilder();
        for (String part : path.split("/")) {
            if (part.isEmpty() || part.equals(".")) continue;
            if (part.equals("..")) return "";
            if (out.length() > 0) out.append('/');
            out.append(part);
        }
        return out.toString();
    }
}
