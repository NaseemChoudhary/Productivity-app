package com.floorsheet.productivity

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import kotlin.math.abs

class PrayerReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val prayerId = intent.getStringExtra(EXTRA_PRAYER_ID).orEmpty()
        val label = intent.getStringExtra(EXTRA_LABEL).orEmpty().ifBlank { "Prayer" }
        val offsetMin = intent.getIntExtra(EXTRA_OFFSET_MIN, 0)
        val formattedTime = intent.getStringExtra(EXTRA_TIME).orEmpty()

        PrayerReminderScheduler.ensureChannel(context)

        val body = when {
            offsetMin < 0 -> "$label is in ${abs(offsetMin)} min ($formattedTime)"
            offsetMin > 0 -> "$offsetMin min after $label adhaan ($formattedTime)"
            formattedTime.isNotBlank() -> "It is time for $label ($formattedTime)"
            else -> "It is time for $label"
        }

        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = PendingIntent.getActivity(
            context,
            prayerId.hashCode(),
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, PrayerReminderScheduler.CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("$label Prayer Reminder")
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build()

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_BASE_ID + requestCodeFor(prayerId), notification)
    }

    companion object {
        const val EXTRA_PRAYER_ID = "prayer_id"
        const val EXTRA_LABEL = "prayer_label"
        const val EXTRA_OFFSET_MIN = "offset_min"
        const val EXTRA_TIME = "formatted_time"
        private const val NOTIFICATION_BASE_ID = 4100

        fun requestCodeFor(prayerId: String): Int = when (prayerId.lowercase()) {
            "fajr" -> 1
            "dhuhr" -> 2
            "asr" -> 3
            "maghrib" -> 4
            "isha" -> 5
            else -> (prayerId.hashCode() and 0x7fff)
        }
    }
}

object PrayerReminderScheduler {
    const val CHANNEL_ID = "flowsheet_prayer_reminders"
    private const val PREFS_NAME = "flowsheet_prayer_prefs"
    private const val KEY_REMINDERS_JSON = "saved_reminders_json"
    private val KNOWN_IDS = listOf("fajr", "dhuhr", "asr", "maghrib", "isha")

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return

        val channel = NotificationChannel(
            CHANNEL_ID,
            "Prayer Reminders",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Scheduled reminders for Fajr, Dhuhr, Asr, Maghrib, and Isha"
        }
        manager.createNotificationChannel(channel)
    }

    fun cancelAll(context: Context) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        KNOWN_IDS.forEach { id ->
            val intent = Intent(context, PrayerReminderReceiver::class.java)
            val pending = PendingIntent.getBroadcast(
                context,
                PrayerReminderReceiver.requestCodeFor(id),
                intent,
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            )
            if (pending != null) {
                alarmManager.cancel(pending)
                pending.cancel()
            }
        }
    }

    fun scheduleReminders(context: Context, jsonPayload: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_REMINDERS_JSON, jsonPayload).apply()

        cancelAll(context)
        ensureChannel(context)

        val arr = try {
            JSONArray(jsonPayload.ifBlank { "[]" })
        } catch (_: Exception) {
            return
        }

        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val now = System.currentTimeMillis()
        val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            alarmManager.canScheduleExactAlarms()

        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val prayerId = obj.optString("id", "").ifBlank { continue }
            val label = obj.optString("label", prayerId)
            val offsetMin = obj.optInt("offsetMin", 0)
            val formattedTime = obj.optString("formattedTime", "")
            val triggerAt = obj.optLong("triggerAt", 0L)

            if (triggerAt <= now) continue

            val intent = Intent(context, PrayerReminderReceiver::class.java).apply {
                putExtra(PrayerReminderReceiver.EXTRA_PRAYER_ID, prayerId)
                putExtra(PrayerReminderReceiver.EXTRA_LABEL, label)
                putExtra(PrayerReminderReceiver.EXTRA_OFFSET_MIN, offsetMin)
                putExtra(PrayerReminderReceiver.EXTRA_TIME, formattedTime)
            }

            val pending = PendingIntent.getBroadcast(
                context,
                PrayerReminderReceiver.requestCodeFor(prayerId),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            try {
                if (canExact) {
                    alarmManager.setExactAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        triggerAt,
                        pending
                    )
                } else {
                    alarmManager.setAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        triggerAt,
                        pending
                    )
                }
            } catch (_: SecurityException) {
                alarmManager.setAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    triggerAt,
                    pending
                )
            }
        }
    }

    fun rescheduleSaved(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val saved = prefs.getString(KEY_REMINDERS_JSON, null) ?: return
        scheduleReminders(context, saved)
    }
}
