// Keeps Ankhwiz running while its window is not on screen, for the two jobs
// that need it: the dictionary connection (you read in the browser, Ankhwiz
// takes the cards) and listening rounds (the phone is in your pocket).
// Android asks for a notification while such a service runs; it says what is
// going on, opens Ankhwiz when tapped, and goes away when the job ends.

package app.ankhwiz;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

public class KeepAliveService extends Service {
    private static final String CHANNEL = "running";
    private static final int ID = 7;

    /** Start with a sentence for the notification, or stop when it is empty. */
    static void set(Context context, String text) {
        Intent intent = new Intent(context, KeepAliveService.class);
        if (text == null || text.isEmpty()) {
            context.stopService(intent);
            return;
        }
        intent.putExtra("text", text);
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
            else context.startService(intent);
        } catch (Exception e) {
            // Android refuses this from the background; the job runs while the app is on screen, as before.
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String text = intent == null ? null : intent.getStringExtra("text");
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Running in the background", NotificationManager.IMPORTANCE_LOW));
            b = new Notification.Builder(this, CHANNEL);
        } else {
            b = new Notification.Builder(this);
        }
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        b.setSmallIcon(getApplicationInfo().icon)
                .setContentTitle("Ankhwiz")
                .setContentText(text == null ? "" : text)
                .setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this, 3, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(ID, b.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(ID, b.build());
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (text == null) stopSelf();
        return START_NOT_STICKY;
    }

    /** Swiping Ankhwiz away ends the job too: the interface that does the work is gone. */
    @Override
    public void onTaskRemoved(Intent root) {
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
