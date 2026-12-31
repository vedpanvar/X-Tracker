# Native Android Home-Screen Widget (In Development — Kotlin + Jetpack Glance)

This folder holds a starter `DailyProgressWidget.kt` Glance composable aligned with the shared `Task` / `DailyCompletion` model.

> **Status:** Planned / in development. X Tracker currently runs as a standalone local-storage Windows desktop widget; cloud sync and account sign-in are not currently enabled.

## Future Architecture Plan (Requires Android Studio)
- **Widget Engine**: Jetpack Glance (`androidx.glance:glance-appwidget`) for genuine interactive home-screen checkboxes without opening the full app.
- **Local Cache**: Room SQLite database storing tasks, `daily_completions`, and an offline outbox table.
- **Background Sync** *(future)*: `WorkManager` (`OneTimeWorkRequest` with network constraint + exponential backoff) for optional cross-device sync.
- **Minimal Permissions**: Request `INTERNET` and `ACCESS_NETWORK_STATE` only if cloud sync is enabled. Never request contacts, SMS, call logs, camera, microphone, or location.
