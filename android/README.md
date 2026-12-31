# Native Android Home-Screen Widget (In Development — Kotlin + Jetpack Glance)

This folder holds a starter `DailyProgressWidget.kt` Glance composable aligned with the shared `Task` / `DailyCompletion` model.

> **Status:** Planned / in development. X Tracker currently runs as a standalone local-storage Windows desktop widget.

## Future Architecture Plan (Requires Android Studio)
- **Widget Engine**: Jetpack Glance (`androidx.glance:glance-appwidget`) for genuine interactive home-screen checkboxes without opening the full app.
- **Local Cache**: Room SQLite database storing tasks, `daily_completions`, and local history.
- **Minimal Permissions**: Avoid unnecessary permissions; never request contacts, SMS, call logs, camera, microphone, or location.
