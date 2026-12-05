package cc.zsakvo.haiku;

import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.*;
import android.media.session.*;
import android.net.wifi.WifiManager;
import android.os.*;
import android.util.Log;
import org.json.*;
import java.util.Objects;

/** Projects the Rust player onto Android's system controls. All service state lives on main. */
public final class HaikuPlaybackService extends Service {
    private static final String CHANNEL = "haiku.playback";
    private static final int NOTIFICATION = 4106;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final long GRACE = 10 * 60_000L;
    private static HaikuPlaybackService instance;
    private static JSONObject latest;
    private static boolean active, starting;
    private static long observed;

    private static native void event(String name, double value);
    private static void command(String name) { event(name, 0); }

    /** JNI supplies one position anchor per discrete playback change. */
    public static void publish(Context context, String json, boolean wantsAudio) {
        final long timestamp = SystemClock.elapsedRealtime();
        MAIN.post(() -> {
            try { latest = json == null ? null : new JSONObject(json); }
            catch (JSONException e) { throw new IllegalArgumentException(e); }
            active = wantsAudio;
            observed = timestamp;
            if (instance != null && !instance.stopping) {
                if (latest == null) instance.finish();
                else instance.render();
            } else if (active && !starting) {
                Intent start = new Intent(context, HaikuPlaybackService.class);
                try {
                    if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(start);
                    else context.startService(start);
                    starting = true;
                } catch (IllegalStateException | SecurityException e) {
                    Log.w("Haiku", "Cannot start playback service", e);
                    command("pause");
                }
            }
        });
    }

    private MediaSession session;
    private AudioManager audio;
    private AudioFocusRequest focusRequest;
    private PowerManager.WakeLock cpu;
    private WifiManager.WifiLock wifi;
    private String coverPath;
    private Bitmap cover;
    private boolean foreground, stopping, focused, interrupted, gracePending;
    private final Runnable graceExpired = () -> {
        gracePending = false;
        leaveForeground();
    };
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { command("pause"); }
    };
    private final AudioManager.OnAudioFocusChangeListener focus = change -> {
        switch (change) {
            case AudioManager.AUDIOFOCUS_LOSS:
                interrupted = false;
                abandonFocus();
                command("pause");
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                interrupted = true;
                command("interrupt");
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                command("duck");
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                interrupted = false;
                command("unduck");
                command("gain");
                break;
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        instance = this;
        audio = (AudioManager)getSystemService(AUDIO_SERVICE);
        AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
        if (Build.VERSION.SDK_INT >= 26) {
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attributes).setWillPauseWhenDucked(true)
                    .setOnAudioFocusChangeListener(focus, MAIN).build();
            NotificationChannel channel = new NotificationChannel(CHANNEL, "正在播放", NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null, null);
            channel.enableVibration(false);
            ((NotificationManager)getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(channel);
        }
        cpu = ((PowerManager)getSystemService(POWER_SERVICE))
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Haiku:Playback");
        wifi = ((WifiManager)getApplicationContext().getSystemService(WIFI_SERVICE))
                .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Haiku:Playback");
        session = new MediaSession(this, "Haiku");
        session.setPlaybackToLocal(attributes);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { command("play"); }
            @Override public void onPause() { command("pause"); }
            @Override public void onStop() { command("stop"); }
            @Override public void onSkipToNext() { command("next"); }
            @Override public void onSkipToPrevious() { command("previous"); }
            @Override public void onSeekTo(long ms) { event("seek", ms / 1000.0); }
        }, MAIN);
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(noisy, filter);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        starting = false;
        stopping = false;
        // Even if stop raced with service creation, honor startForegroundService's contract.
        if (!foreground) promote();
        if (latest == null) { finish(); return START_NOT_STICKY; }
        if (intent != null && intent.getAction() != null) command(intent.getAction());
        render();
        if (Build.VERSION.SDK_INT >= 33 && active &&
                checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            SharedPreferences prefs = getSharedPreferences(CHANNEL, MODE_PRIVATE);
            if (!prefs.getBoolean("requested", false)) {
                prefs.edit().putBoolean("requested", true).apply();
                command("notifications");
            }
        }
        return START_NOT_STICKY;
    }

    private void render() {
        boolean playing = latest.optBoolean("playing");
        String path = latest.isNull("artwork_path") ? null : latest.optString("artwork_path");
        if (!Objects.equals(path, coverPath)) {
            coverPath = path;
            cover = path == null ? null : BitmapFactory.decodeFile(path);
        }
        session.setMetadata(new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, latest.optString("title"))
                .putString(MediaMetadata.METADATA_KEY_ARTIST, latest.optString("artist"))
                .putString(MediaMetadata.METADATA_KEY_ALBUM, latest.optString("album"))
                .putLong(MediaMetadata.METADATA_KEY_DURATION, (long)(latest.optDouble("duration") * 1000))
                .putBitmap(MediaMetadata.METADATA_KEY_ART, cover).build());
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_STOP | PlaybackState.ACTION_SEEK_TO;
        if (latest.optBoolean("can_next")) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
        if (latest.optBoolean("can_previous")) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        int state = playing ? PlaybackState.STATE_PLAYING : active ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PAUSED;
        session.setPlaybackState(new PlaybackState.Builder().setActions(actions)
                .setState(state, (long)(latest.optDouble("position") * 1000), playing ? 1f : 0f, observed).build());
        session.setActive(true);
        if (active) {
            MAIN.removeCallbacks(graceExpired);
            gracePending = false;
            promote();
            if (!focused) {
                int result = Build.VERSION.SDK_INT >= 26 ? audio.requestAudioFocus(focusRequest)
                        : audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
                focused = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
                if (!focused) { command("pause"); return; }
            }
            if (!cpu.isHeld()) cpu.acquire();
            if (!wifi.isHeld()) wifi.acquire();
        } else {
            unlock();
            if (!interrupted) abandonFocus();
            if (foreground) {
                promote();
                if (!gracePending) {
                    gracePending = true;
                    MAIN.postDelayed(graceExpired, GRACE);
                }
            }
        }
    }

    private void promote() {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL)
                : new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW);
        b.setSmallIcon(android.R.drawable.ic_media_play).setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC).setOngoing(active);
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch != null) b.setContentIntent(PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE));
        if (latest != null) b.setContentTitle(latest.optString("title")).setContentText(latest.optString("artist")).setLargeIcon(cover);
        int count = 0;
        if (latest != null && latest.optBoolean("can_previous")) { action(b, "previous", "上一首", android.R.drawable.ic_media_previous); count++; }
        action(b, active ? "pause" : "play", active ? "暂停" : "播放", active ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play);
        count++;
        if (latest != null && latest.optBoolean("can_next")) { action(b, "next", "下一首", android.R.drawable.ic_media_next); count++; }
        int[] compact = new int[count];
        for (int i = 0; i < count; i++) compact[i] = i;
        b.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(compact));
        startForeground(NOTIFICATION, b.build());
        foreground = true;
    }

    private void action(Notification.Builder b, String name, String label, int icon) {
        Intent intent = new Intent(this, HaikuPlaybackService.class).setAction(name);
        b.addAction(icon, label, PendingIntent.getService(this, 0, intent, PendingIntent.FLAG_IMMUTABLE));
    }
    private void unlock() {
        if (cpu.isHeld()) cpu.release();
        if (wifi.isHeld()) wifi.release();
    }
    private void abandonFocus() {
        if (focused) {
            if (Build.VERSION.SDK_INT >= 26) audio.abandonAudioFocusRequest(focusRequest);
            else audio.abandonAudioFocus(focus);
            focused = false;
            command("unduck");
        }
    }
    private void leaveForeground() {
        stopForeground(true);
        foreground = false;
    }
    private void finish() {
        stopping = true;
        MAIN.removeCallbacks(graceExpired);
        gracePending = false;
        interrupted = false;
        unlock();
        abandonFocus();
        session.setActive(false);
        leaveForeground();
        stopSelf();
    }
    @Override public void onDestroy() {
        MAIN.removeCallbacks(graceExpired);
        unregisterReceiver(noisy);
        unlock();
        abandonFocus();
        session.release();
        instance = null;
        starting = false;
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
