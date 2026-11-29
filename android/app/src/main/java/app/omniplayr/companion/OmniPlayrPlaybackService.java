package app.omniplayr.companion;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import androidx.webkit.JavaScriptReplyProxy;
import org.json.JSONException;
import org.json.JSONObject;

public class OmniPlayrPlaybackService extends Service {
    private static final int NOTIFICATION_ID = 1;
    private static final String CHANNEL = "playback";
    private static final String ACTION_PREFIX = "app.omniplayr.companion.playback.";
    private static final String[] ACTIONS = {"play", "pause", "previoustrack", "nexttrack"};

    final class LocalBinder extends Binder {
        OmniPlayrPlaybackService getService() { return OmniPlayrPlaybackService.this; }
    }

    private final LocalBinder binder = new LocalBinder();
    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            if (action != null && action.startsWith(ACTION_PREFIX)) {
                sendCommand(action.substring(ACTION_PREFIX.length()), -1);
            }
        }
    };

    private NotificationManager notifications;
    private MediaSession session;
    private PendingIntent reopen;
    private Bitmap logo;
    private Bitmap artwork;
    private String artworkData = "";
    private JavaScriptReplyProxy page;
    private boolean foreground;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable leaveForeground = () -> {
        stopForeground(STOP_FOREGROUND_DETACH);
        foreground = false;
    };
    private final Runnable clearIdleSession = this::clear;

    @Override public void onCreate() {
        super.onCreate();
        notifications = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            notifications.createNotificationChannel(new NotificationChannel(
                CHANNEL, getString(R.string.media_playback), NotificationManager.IMPORTANCE_LOW));
        }

        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            reopen = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE);
        }
        Drawable icon = getDrawable(R.mipmap.ic_launcher_round);
        if (icon != null) {
            logo = Bitmap.createBitmap(192, 192, Bitmap.Config.ARGB_8888);
            icon.setBounds(0, 0, logo.getWidth(), logo.getHeight());
            icon.draw(new Canvas(logo));
        }

        session = new MediaSession(this, "OmniPlayr");
        session.setSessionActivity(reopen);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { sendCommand("play", -1); }
            @Override public void onPause() { sendCommand("pause", -1); }
            @Override public void onSkipToPrevious() { sendCommand("previoustrack", -1); }
            @Override public void onSkipToNext() { sendCommand("nexttrack", -1); }
            @Override public void onSeekTo(long milliseconds) { sendCommand("seekto", milliseconds); }
        });
        IntentFilter filter = new IntentFilter();
        for (String action : ACTIONS) filter.addAction(ACTION_PREFIX + action);
        ContextCompat.registerReceiver(this, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override public IBinder onBind(Intent intent) {
        return binder;
    }

    void update(JSONObject snapshot, JavaScriptReplyProxy source) {
        String state = snapshot.optString("state");
        if ("none".equals(state)) {
            if (session.isActive()) {
                handler.removeCallbacks(clearIdleSession);
                handler.postDelayed(clearIdleSession, 5_000);
            }
            return;
        }
        boolean playing = "playing".equals(state);
        // A restored but unplayed track does not need a notification.
        if (!playing && (!"paused".equals(state) || !session.isActive())) return;
        handler.removeCallbacks(clearIdleSession);
        page = source;

        String title = readLabel(snapshot, "title");
        if (title.isEmpty()) title = getString(R.string.app_name);
        String artist = readLabel(snapshot, "artist");
        String album = readLabel(snapshot, "album");
        Bitmap cover = mediaArtwork(snapshot.optString("artwork"));
        long duration = toMilliseconds(snapshot.optDouble("duration"));
        long position = toMilliseconds(snapshot.optDouble("position"));
        double rate = snapshot.optDouble("rate", 1);
        float speed = Double.isFinite(rate) && rate > 0 && rate <= 16 ? (float) rate : 1;
        boolean previous = snapshot.optBoolean("previous");
        boolean next = snapshot.optBoolean("next");

        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE;
        if (previous) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        if (next) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
        if (duration > 0) actions |= PlaybackState.ACTION_SEEK_TO;
        session.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover)
            .putBitmap(MediaMetadata.METADATA_KEY_ART, cover)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration)
            .build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(actions)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                duration > 0 ? Math.min(position, duration) : position,
                playing ? speed : 0)
            .build());
        session.setActive(true);

        Notification notification = mediaNotification(title, artist, album, cover, playing, previous, next);
        if (playing) handler.removeCallbacks(leaveForeground);
        if (playing && !foreground) {
            try {
                startForeground(NOTIFICATION_ID, notification);
                foreground = true;
                return;
            } catch (IllegalStateException denied) {
                // Android may reject promotion if playback started after the app was backgrounded.
                Log.w("OmniPlayrPlayback", "Could not promote playback service", denied);
            }
        } else if (!playing && foreground) {
            handler.removeCallbacks(leaveForeground);
            // Track changes and brief pauses can occur with the screen off.
            handler.postDelayed(leaveForeground, 30_000);
        }
        notifications.notify(NOTIFICATION_ID, notification);
    }

    private Notification mediaNotification(String title, String artist, String album, Bitmap cover,
                                           boolean playing, boolean previous, boolean next) {
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        Notification.MediaStyle style = new Notification.MediaStyle()
            .setMediaSession(session.getSessionToken());
        builder.setStyle(style)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)
            .setLargeIcon(cover)
            .setContentTitle(title)
            .setContentText(artist)
            .setSubText(album.isEmpty() ? null : album)
            .setContentIntent(reopen)
            .setShowWhen(false)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(playing);
        if (Build.VERSION.SDK_INT >= 31) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        }
        if (previous) builder.addAction(button("previoustrack", android.R.drawable.ic_media_previous, R.string.media_previous));
        builder.addAction(playing
            ? button("pause", android.R.drawable.ic_media_pause, R.string.media_pause)
            : button("play", android.R.drawable.ic_media_play, R.string.media_play));
        if (next) builder.addAction(button("nexttrack", android.R.drawable.ic_media_next, R.string.media_next));
        if (previous && next) style.setShowActionsInCompactView(0, 1, 2);
        else if (previous || next) style.setShowActionsInCompactView(0, 1);
        else style.setShowActionsInCompactView(0);
        return builder.build();
    }

    private Bitmap mediaArtwork(String encoded) {
        if (!encoded.equals(artworkData)) {
            artworkData = encoded;
            artwork = null;
            if (!encoded.isEmpty() && encoded.length() <= 96 * 1024) {
                try {
                    byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
                    BitmapFactory.Options options = new BitmapFactory.Options();
                    options.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
                    if (options.outWidth > 0 && options.outWidth <= 384 &&
                        options.outHeight > 0 && options.outHeight <= 384) {
                        artwork = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    }
                } catch (IllegalArgumentException ignored) {
                    // Keep the app icon for invalid artwork.
                }
            }
        }
        return artwork == null ? logo : artwork;
    }

    private Notification.Action button(String action, int icon, int label) {
        Intent intent = new Intent(ACTION_PREFIX + action).setPackage(getPackageName());
        PendingIntent pending = PendingIntent.getBroadcast(this, 0, intent, PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(
            android.graphics.drawable.Icon.createWithResource(this, icon), getString(label), pending).build();
    }

    private void sendCommand(String action, long milliseconds) {
        if (page == null) return;
        try {
            JSONObject command = new JSONObject().put("action", action);
            if (milliseconds >= 0) command.put("seekTime", milliseconds / 1000.0);
            page.postMessage(command.toString());
        } catch (JSONException error) {
            Log.w("OmniPlayrPlayback", "Could not send media command", error);
        }
    }

    void clear() {
        handler.removeCallbacks(clearIdleSession);
        handler.removeCallbacks(leaveForeground);
        page = null;
        artwork = null;
        artworkData = "";
        session.setActive(false);
        if (foreground) stopForeground(STOP_FOREGROUND_REMOVE);
        foreground = false;
        notifications.cancel(NOTIFICATION_ID);
    }

    private static long toMilliseconds(double seconds) {
        return Double.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
    }

    private static String readLabel(JSONObject snapshot, String key) {
        String label = snapshot.optString(key, "");
        return label.substring(0, Math.min(512, label.length()));
    }

    @Override public void onDestroy() {
        clear();
        session.release();
        unregisterReceiver(receiver);
        super.onDestroy();
    }
}
