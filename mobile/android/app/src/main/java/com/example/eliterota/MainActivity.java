package com.example.eliterota;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        createChannels();
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    // The names are used by supabase/functions/_shared/nativePush.ts.
    // Android ignores changes to a channel it already has, so a new sound needs a new channel id.
    private void createChannels() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel("shifts", "Shifts and messages", NotificationManager.IMPORTANCE_HIGH)
        );

        // Plays as an alarm, not a notification, so it uses the alarm volume and still sounds on silent
        NotificationChannel urgent = new NotificationChannel("urgent", "Panic alarms and missed check calls", NotificationManager.IMPORTANCE_HIGH);
        urgent.setSound(
            Uri.parse("android.resource://" + getPackageName() + "/raw/alarm"),
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        );
        urgent.enableVibration(true);
        urgent.setVibrationPattern(new long[] { 0, 500, 200, 500, 200, 500 });
        manager.createNotificationChannel(urgent);
    }
}
