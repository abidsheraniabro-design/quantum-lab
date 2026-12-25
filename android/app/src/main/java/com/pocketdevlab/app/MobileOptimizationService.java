package com.pocketdevlab.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Foreground service that keeps the app alive (and awake) while a long CLI
 * run or Gradle build is active in the PRoot Linux runtime.
 *
 * The service:
 * - calls startForeground(...) with a notification as soon as work starts,
 * - acquires a PARTIAL_WAKE_LOCK while the long operation is active,
 * - releases the wake lock when the operation stops (stopWork / onDestroy).
 */
public class MobileOptimizationService extends Service {

    public static final String ACTION_STOP = "com.pocketdevlab.app.MobileOptimizationService.ACTION_STOP";
    private static final String CHANNEL_ID = "pdl_mobile_optimization";
    private static final int NOTIFICATION_ID = 4501;
    private static final String NO_REASON = "Long operation";
    private static final long WAKELOCK_TIMEOUT_MS = 2L * 60L * 60L * 1000L; // 2h

    private static Context sAppContext;
    private static volatile String sWorkReason;

    private PowerManager.WakeLock wakeLock;
    private boolean foregroundStarted;

    private static Context appContext() {
        return sAppContext;
    }

    /** Registers the application context so the static API can start the service. */
    public static synchronized void init(Context context) {
        sAppContext = context == null ? null : context.getApplicationContext();
    }

    /** Starts the foreground service for a long operation. */
    public static synchronized void startWork(String reason) {
        startWork(reason, appContext());
    }

    /** Starts the foreground service for a long operation using the given context. */
    public static synchronized void startWork(String reason, Context context) {
        Context app = context == null ? appContext() : context.getApplicationContext();
        if (app == null) return;
        sWorkReason = reason;
        Intent intent = new Intent(app, MobileOptimizationService.class);
        dispatchStartIntent(intent, app);
    }

    /** Stops the foreground service and releases the wake lock. */
    public static synchronized void stopWork() {
        Context app = appContext();
        if (app == null) return;
        Intent intent = new Intent(app, MobileOptimizationService.class);
        intent.setAction(ACTION_STOP);
        dispatchStopIntent(intent, app);
        sWorkReason = null;
    }

    /**
     * Starting work on Android O+ must use startForegroundService() so the
     * system expects startForeground() within the grace period.
     */
    private static void dispatchStartIntent(Intent intent, Context app) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            app.startForegroundService(intent);
        } else {
            app.startService(intent);
        }
    }

    /**
     * Stopping must NOT use startForegroundService(): the ACTION_STOP command
     * only tears the service down and never calls startForeground(), which
     * would trigger an Android O+ "did not start in time" failure. Use
     * startService() so the already-running foreground service receives the
     * stop command; if background restrictions reject that, stopService() still
     * below runs onDestroy()/onTaskRemoved() cleanup.
     */
    private static void dispatchStopIntent(Intent intent, Context app) {
        try {
            app.startService(intent);
        } catch (Exception e) {
            try { app.stopService(intent); } catch (Exception ignored) { }
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        init(getApplicationContext());
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            releaseWakeLock();
            if (foregroundStarted) {
                stopForeground(STOP_FOREGROUND_REMOVE);
                foregroundStarted = false;
            }
            stopSelf();
            return START_NOT_STICKY;
        }
        startForegroundNow();
        acquireWakeLock();
        return START_NOT_STICKY;
    }

    /** The service must call startForeground within the first seconds of start. */
    private void startForegroundNow() {
        if (foregroundStarted) return;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel channel = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            channel = new NotificationChannel(CHANNEL_ID, "Quantum Lab", NotificationManager.IMPORTANCE_LOW);
            manager.createNotificationChannel(channel);
        }
        Notification.Builder builder = channel != null
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        String reason = sWorkReason == null || sWorkReason.trim().isEmpty()
                ? NO_REASON
                : sWorkReason;
        builder.setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("Quantum Lab")
                .setContentText("Long operation running: " + reason)
                .setOngoing(true)
                .setAutoCancel(false);
        startForeground(NOTIFICATION_ID, builder.build());
        foregroundStarted = true;
    }

    private void acquireWakeLock() {
        PowerManager powerManager = (PowerManager) getSystemService(POWER_SERVICE);
        if (powerManager == null) return;
        wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pdl_mobile_optimization");
        wakeLock.acquire(WAKELOCK_TIMEOUT_MS);   // timeout-based acquire
    }

    private void releaseWakeLock() {
        if (wakeLock != null) {
            try {
                if (wakeLock.isHeld()) wakeLock.release();
            } catch (RuntimeException ignored) { }
            wakeLock = null;
        }
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        if (foregroundStarted) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            foregroundStarted = false;
        }
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        releaseWakeLock();
        stopSelf();
    }
}
