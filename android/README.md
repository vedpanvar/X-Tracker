# Native Android Home-Screen Widget (Phase 7 — Kotlin + Jetpack Glance)

This folder holds the starter `DailyProgressWidget.kt` Glance composable aligned with the shared `Task` / `DailyCompletion` model.

## Architecture Plan (Requires Android Studio)
- **Widget Engine**: Jetpack Glance (`androidx.glance:glance-appwidget`) for genuine interactive home-screen checkboxes without opening the full app.
- **Local Cache**: Room SQLite database storing synced tasks, `daily_completions`, and an offline outbox table.
- **Background Sync**: `WorkManager` (`OneTimeWorkRequest` with network constraint + exponential backoff) uploading pending mutations to Firebase Firestore.
- **Secure Session**: Use Firebase Auth Android SDK (which manages token refresh securely via Android Keystore / Encrypted storage).
- **Minimal Permissions**: Request `INTERNET` and `ACCESS_NETWORK_STATE` only. Never request contacts, SMS, call logs, camera, microphone, or location.
