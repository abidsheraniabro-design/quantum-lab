package com.pocketdevlab.app.linux;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.pocketdevlab.app.MobileOptimizationService;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * Persistent CLI bridge running inside the bundled Ubuntu/PRoot environment.
 *
 * Each supported CLI (claude/codex/opencode/gemini) gets at most one
 * long-lived child process with line-delimited JSON framing on stdin/stdout.
 * The WebView talks to this class through MainActivity.NativeBridge:
 *
 *   linuxDiscoverCli        -> resolve binary + --version inside PRoot
 *   linuxConfirmAndStartCli -> first-use native approval dialog, then spawn
 *   linuxSendCliLine        -> write one JSON line to child stdin
 *   linuxStopCli             -> close stdin / terminate the child process
 *
 * claude runs its verified stream-json mode. The other adapters have no
 * verified long-lived stdio JSON mode and are run by the JS/Node adapter
 * fallback unless a compatible line-protocol adapter binary is supplied.
 */
public final class CliBridge {

    private static final String TAG = "PdlCliBridge";
    private static final int MAX_LINE_BYTES = 512 * 1024;
    private static final int VERSION_TIMEOUT_MS = 12000;
    private static final Pattern SAFE_PATH_CHARS = Pattern.compile("[A-Za-z0-9_./~:@+-]+");

    private static final Map<String, String> CLI_BINS;
    private static final Map<String, String> CLI_NAMES;

    static {
        Map<String, String> bins = new LinkedHashMap<>();
        bins.put("claude-cli", "claude");
        bins.put("codex-cli", "codex");
        bins.put("opencode-cli", "opencode");
        bins.put("gemini-cli", "gemini");
        bins.put("agy-cli", "agy");
        CLI_BINS = Collections.unmodifiableMap(bins);

        Map<String, String> names = new LinkedHashMap<>();
        names.put("claude-cli", "Claude Code");
        names.put("codex-cli", "Codex");
        names.put("opencode-cli", "OpenCode");
        names.put("gemini-cli", "Gemini CLI");
        names.put("agy-cli", "Antigravity");
        CLI_NAMES = Collections.unmodifiableMap(names);
    }

    private final Activity activity;
    private final Context appContext;
    private final LinuxManager linuxManager;
    private final LinuxInstaller installer;
    private final EventSink sink;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private final Map<String, String> confirmed = new ConcurrentHashMap<>();

    public CliBridge(Context context, LinuxManager linuxManager, EventSink sink) {
        this.appContext = context.getApplicationContext();
        this.activity = context instanceof Activity ? (Activity) context : null;
        this.linuxManager = linuxManager;
        this.installer = linuxManager.cliInstaller();
        this.sink = sink;
    }

    /** Resolves a CLI binary inside the Ubuntu rootfs and reads its version. */
    public String discoverCli(String cliId, String requestedBin, String overridePath) {
        try {
            validateCliId(cliId);
            if (!installer.isInstalled()) {
                return errorJson("Install the Ubuntu runtime first");
            }
            String guestPath = resolveGuestBinary(cliId, overridePath);
            String version = readVersion(guestPath);
            JSONObject out = new JSONObject();
            out.put("ok", true);
            out.put("id", cliId);
            out.put("cliId", cliId);
            out.put("name", CLI_NAMES.get(cliId));
            out.put("bin", CLI_BINS.get(cliId));
            out.put("path", guestPath);
            out.put("version", version);
            out.put("transport", "native-proot");
            out.put("verified", "unverified");
            return out.toString();
        } catch (Exception e) {
            return errorJson(friendly(e));
        }
    }

    /**
     * Shows the native first-use approval dialog (binary path + version) and
     * starts the persistent PRoot child process for the CLI.
     */
    public String confirmAndStartCli(String cliId, String path, String version, String mode) {
        try {
            validateCliId(cliId);
            if (!installer.isInstalled()) {
                return errorJson("Install the Ubuntu runtime first");
            }
            String selectedMode = mode == null || mode.trim().isEmpty() ? "claude-stream-json" : mode.trim();
            if (!"claude-stream-json".equals(selectedMode) && !"direct-adapter".equals(selectedMode)) {
                JSONObject out = new JSONObject();
                out.put("ok", false);
                out.put("fallback", true);
                out.put("error", "USE_ARGV_FALLBACK");
                return out.toString();
            }
            if (!"direct-adapter".equals(selectedMode) && !"claude-cli".equals(cliId)) {
                JSONObject out = new JSONObject();
                out.put("ok", false);
                out.put("fallback", true);
                out.put("error", "USE_ARGV_FALLBACK");
                return out.toString();
            }

            String guestPath = resolveGuestBinary(cliId, path);
            String effectiveVersion = version == null ? "" : version.trim();
            if (effectiveVersion.isEmpty()) {
                effectiveVersion = readVersion(guestPath);
            }

            String approvalKey = guestPath + "\n" + effectiveVersion;
            if (!approvalKey.equals(confirmed.get(cliId))) {
                if (!requestApproval(cliId, guestPath, effectiveVersion)) {
                    JSONObject out = new JSONObject();
                    out.put("ok", false);
                    out.put("code", "CONFIRMATION_CANCELLED");
                    out.put("error", "Binary confirmation cancelled");
                    return out.toString();
                }
                confirmed.put(cliId, approvalKey);
            }

            Session existing = sessions.get(cliId);
            if (existing != null && existing.isAlive()) {
                if (guestPath.equals(existing.guestPath) && selectedMode.equals(existing.mode)) {
                    refreshMobileOptimization();
                    JSONObject out = new JSONObject();
                    out.put("ok", true);
                    out.put("cliId", cliId);
                    out.put("path", guestPath);
                    out.put("version", effectiveVersion);
                    out.put("reused", true);
                    return out.toString();
                }
                stopCli(cliId);
            }

            Session session = startSession(cliId, guestPath, selectedMode);
            sessions.put(cliId, session);
            refreshMobileOptimization();

            JSONObject out = new JSONObject();
            out.put("ok", true);
            out.put("cliId", cliId);
            out.put("path", guestPath);
            out.put("version", effectiveVersion);
            return out.toString();
        } catch (Exception e) {
            return errorJson(friendly(e));
        }
    }

    /** Writes one line-delimited JSON frame to the persistent child. */
    public boolean sendCliLine(String cliId, String reqId, String line) {
        if (cliId == null || line == null) return false;
        if (line.indexOf('\0') >= 0) return false;
        if (line.getBytes(StandardCharsets.UTF_8).length > MAX_LINE_BYTES) return false;
        Session session = sessions.get(cliId);
        if (session == null || !session.isAlive()) return false;
        return session.writeLine(line);
    }

    /** Stops the persistent child process for a CLI. */
    public void stopCli(String cliId) {
        if (cliId == null) return;
        Session session = sessions.remove(cliId);
        if (session == null) return;
        session.stop(true);
        refreshMobileOptimization();
    }

    /** Stops every persistent CLI child; called from Activity.onDestroy. */
    public void shutdown() {
        for (String cliId : new ArrayList<>(sessions.keySet())) {
            stopCli(cliId);
        }
        sessions.clear();
        refreshMobileOptimization();
    }

    /**
     * Keeps the Android foreground service + wake lock active while at least
     * one long-lived CLI child process is running, and releases it when the
     * last session stops or exits.
     */
    private void refreshMobileOptimization() {
        boolean anyAlive = false;
        for (Session session : sessions.values()) {
            if (session != null && session.isAlive()) {
                anyAlive = true;
                break;
            }
        }
        if (anyAlive) {
            MobileOptimizationService.startWork("cli-bridge", appContext);
        } else {
            MobileOptimizationService.stopWork();
        }
    }

    private void validateCliId(String cliId) {
        if (cliId == null || !CLI_BINS.containsKey(cliId)) {
            throw new IllegalArgumentException("Unsupported CLI: " + cliId);
        }
    }

    private String resolveGuestBinary(String cliId, String overridePath) throws IOException {
        validateCliId(cliId);
        String bin = CLI_BINS.get(cliId);
        List<String> candidates = new ArrayList<>();
        String override = overridePath == null ? "" : overridePath.trim();
        if (!override.isEmpty()) {
            validateGuestPath(override);
            if (!override.startsWith("/")) {
                throw new IOException("Override path must be an absolute Ubuntu path");
            }
            candidates.add(normalizeGuestPath(override));
        } else {
            candidates.add("/root/.npm-global/bin/" + bin);
            candidates.add("/root/.local/bin/" + bin);
            candidates.add("/usr/local/bin/" + bin);
            candidates.add("/root/.opencode/bin/" + bin);
            candidates.add("/usr/bin/" + bin);
            candidates.add("/bin/" + bin);
        }

        File rootfs = installer.getRootfs().getCanonicalFile();
        String rootPrefix = rootfs.getAbsolutePath() + File.separator;
        for (String guestPath : candidates) {
            File host = new File(rootfs, guestPath.substring(1));
            File canonical = host.getCanonicalFile();
            String canonicalPath = canonical.getAbsolutePath();
            if (!canonicalPath.startsWith(rootPrefix)) {
                throw new IOException("CLI path escapes the Ubuntu root filesystem");
            }
            if (canonical.isFile()) {
                return guestPath;
            }
        }
        throw new IOException(CLI_NAMES.get(cliId) + " (" + bin + ") was not found inside the Ubuntu runtime");
    }

    private void validateGuestPath(String guestPath) throws IOException {
        if (guestPath.length() > 1024) throw new IOException("CLI path is too long");
        if (guestPath.indexOf('\0') >= 0 || guestPath.indexOf('\n') >= 0 || guestPath.indexOf('\r') >= 0) {
            throw new IOException("CLI path contains control characters");
        }
        if (guestPath.contains("..") || guestPath.contains("\\\\") || guestPath.contains("\"")) {
            throw new IOException("CLI path contains disallowed characters");
        }
        if (!SAFE_PATH_CHARS.matcher(guestPath).matches()) {
            throw new IOException("CLI path contains disallowed characters");
        }
    }

    private String normalizeGuestPath(String guestPath) throws IOException {
        String[] parts = guestPath.split("/");
        List<String> clean = new ArrayList<>();
        for (String part : parts) {
            if (part.isEmpty() || ".".equals(part)) continue;
            if ("..".equals(part)) throw new IOException("CLI path must not contain '..'");
            clean.add(part);
        }
        if (clean.isEmpty()) throw new IOException("CLI path is empty");
        StringBuilder normalized = new StringBuilder();
        for (String part : clean) {
            normalized.append('/').append(part);
        }
        return normalized.toString();
    }

    private List<String> buildProotCommand(String guestBinary, List<String> extraArgs) {
        boolean useWorkspace = linuxManager.cliProjectId() != null && !linuxManager.cliProjectId().isEmpty();
        String workDir = useWorkspace ? "/workspace" : "/root";
        List<String> cmd = new ArrayList<>();
        for (String part : LinuxSession.prootPrefix(installer, workDir)) cmd.add(part);
        if (useWorkspace) {
            File workspace = installer.workspaceFor(linuxManager.cliProjectId());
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
        cmd.add(guestBinary);
        if (extraArgs != null) cmd.addAll(extraArgs);
        return cmd;
    }

    private String readVersion(String guestPath) throws IOException {
        installer.writeResolvConf();
        List<String> args = new ArrayList<>();
        args.add("--version");
        List<String> cmd = buildProotCommand(guestPath, args);
        ProcessBuilder builder = new ProcessBuilder(cmd);
        builder.redirectErrorStream(true);
        File tmp = installer.getTmpDir();
        if (tmp.isDirectory()) builder.directory(tmp);
        LinuxSession.applyProotEnvironment(builder, installer);

        Process process = builder.start();
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        Thread reader = new Thread(() -> {
            try (InputStream in = process.getInputStream()) {
                byte[] buffer = new byte[2048];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    if (output.size() < 8192) {
                        output.write(buffer, 0, Math.min(read, 8192 - output.size()));
                    }
                }
            } catch (IOException ignored) { }
        }, "pdl-cli-version");
        reader.setDaemon(true);
        reader.start();

        Thread watchdog = new Thread(() -> {
            try {
                Thread.sleep(VERSION_TIMEOUT_MS);
                process.destroy();
            } catch (InterruptedException ignored) { }
        }, "pdl-cli-version-timeout");
        watchdog.setDaemon(true);
        watchdog.start();

        int code;
        try {
            code = process.waitFor();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            process.destroy();
            throw new IOException("Version check interrupted");
        }
        watchdog.interrupt();
        try { reader.join(500); } catch (InterruptedException ignored) { }
        String text = output.toString("UTF-8").trim();
        if (code != 0 && text.isEmpty()) {
            throw new IOException("CLI --version failed with code " + code);
        }
        String first = text.split("\\r?\\n")[0].trim();
        if (first.isEmpty()) first = "unknown";
        return first.length() > 200 ? first.substring(0, 200) : first;
    }

    private boolean requestApproval(String cliId, String guestPath, String version) throws InterruptedException {
        if (activity == null || activity.isFinishing()) return false;
        // NativeBridge calls arrive on a WebView background thread; blocking here
        // lets the JS caller receive a synchronous JSON response after the dialog.
        if (Looper.myLooper() == Looper.getMainLooper()) return false;
        CountDownLatch latch = new CountDownLatch(1);
        AtomicBoolean approved = new AtomicBoolean(false);
        String title = "Allow " + CLI_NAMES.get(cliId) + " CLI?";
        String message = "Binary path: " + guestPath + "\nVersion: " + version
                + "\n\nQuantum Lab will run this CLI inside Ubuntu with a persistent stdio bridge. "
                + "Confirm first use before any prompt is sent.";
        mainHandler.post(() -> {
            try {
                if (activity.isFinishing()) {
                    latch.countDown();
                    return;
                }
                new AlertDialog.Builder(activity)
                        .setTitle(title)
                        .setMessage(message)
                        .setPositiveButton("Confirm & Start", (dialog, which) -> {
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
                Log.w(TAG, "Could not show CLI approval dialog", e);
                latch.countDown();
            }
        });
        latch.await(120, TimeUnit.SECONDS);
        return approved.get();
    }

    private Session startSession(String cliId, String guestPath, String mode) throws IOException {
        installer.writeResolvConf();
        List<String> args = new ArrayList<>();
        if ("claude-stream-json".equals(mode)) {
            args.add("--print");
            args.add("--input-format=stream-json");
            args.add("--output-format=stream-json");
            args.add("--verbose");
        }
        List<String> cmd = buildProotCommand(guestPath, args);
        ProcessBuilder builder = new ProcessBuilder(cmd);
        builder.redirectErrorStream(false);
        File tmp = installer.getTmpDir();
        if (tmp.isDirectory()) builder.directory(tmp);
        LinuxSession.applyProotEnvironment(builder, installer);

        Process process = builder.start();
        MobileOptimizationService.startWork("cli-bridge:" + cliId, appContext);
        Session session = new Session(cliId, guestPath, mode, process);
        Thread reader = new Thread(() -> readLoop(session), "pdl-cli-reader-" + cliId);
        reader.setDaemon(true);
        Thread errReader = new Thread(() -> drainErr(session), "pdl-cli-err-" + cliId);
        errReader.setDaemon(true);
        reader.start();
        errReader.start();
        return session;
    }

    private void readLoop(Session session) {
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(session.process.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                JSONObject payload = new JSONObject();
                payload.put("cliId", session.cliId);
                payload.put("line", line);
                sink.emit("cli-line", payload);
            }
        } catch (Exception e) {
            if (!session.stopping) Log.w(TAG, "CLI stdout read failed: " + e.getMessage());
        }
        int code = -1;
        try {
            code = session.process.waitFor();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        if (sessions.get(session.cliId) == session) {
            sessions.remove(session.cliId);
            refreshMobileOptimization();
        }
        session.closeStdin();
        JSONObject payload = new JSONObject();
        try {
            payload.put("cliId", session.cliId);
            payload.put("code", code);
            String err = session.stderr.toString("UTF-8").trim();
            if (!err.isEmpty()) payload.put("stderr", err.length() > 2000 ? err.substring(err.length() - 2000) : err);
            sink.emit("cli-exit", payload);
        } catch (Exception ignored) { }
    }

    private void drainErr(Session session) {
        try (InputStream err = session.process.getErrorStream()) {
            byte[] buffer = new byte[1024];
            int read;
            while ((read = err.read(buffer)) != -1) {
                session.stderr.write(buffer, 0, read);
                if (session.stderr.size() > 8192) {
                    session.stderr.reset();
                }
            }
        } catch (IOException ignored) { }
    }

    private static String errorJson(String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            out.put("error", message == null ? "Unknown CLI error" : message);
        } catch (Exception ignored) { }
        return out.toString();
    }

    private static String friendly(Exception e) {
        String msg = e.getMessage();
        return msg == null || msg.trim().isEmpty() ? e.getClass().getSimpleName() : msg;
    }

    private final class Session {
        final String cliId;
        final String guestPath;
        final String mode;
        final Process process;
        final OutputStream stdin;
        final ByteArrayOutputStream stderr = new ByteArrayOutputStream();
        final Object writeLock = new Object();
        volatile boolean stopping;

        Session(String cliId, String guestPath, String mode, Process process) {
            this.cliId = cliId;
            this.guestPath = guestPath;
            this.mode = mode;
            this.process = process;
            this.stdin = process.getOutputStream();
        }

        boolean isAlive() {
            try {
                process.exitValue();
                return false;
            } catch (IllegalThreadStateException alive) {
                return !stopping;
            }
        }

        boolean writeLine(String line) {
            synchronized (writeLock) {
                if (stopping || stdin == null) return false;
                try {
                    stdin.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                    stdin.flush();
                    return true;
                } catch (IOException e) {
                    return false;
                }
            }
        }

        void closeStdin() {
            synchronized (writeLock) {
                try { stdin.close(); } catch (IOException ignored) { }
            }
        }

        void stop(boolean graceful) {
            stopping = true;
            if (graceful) {
                writeLine("{\"type\":\"shutdown\"}");
            }
            closeStdin();
            try { process.destroy(); } catch (Exception ignored) { }
        }
    }
}
