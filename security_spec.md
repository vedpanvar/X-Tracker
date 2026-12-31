# Security Specification — Daily Progress / X Tracker (Firestore)

## Data Invariants
1. All user data lives under `/users/{userId}/...`. Access is restricted strictly to `request.auth != null && request.auth.uid == userId && request.auth.token.email_verified == true`.
2. Private PII (`email`, `avatar_url`, `display_name`) in `/users/{userId}` can never be read or listed by other users.
3. Every `Task` document's `id` matches the path `taskId`, its `user_id` matches `request.auth.uid`, and `title` is a non-empty string `<= 80` characters.
4. Every `DailyCompletion` references an existing parent task owned by the same user (`existsAfter(...)`), uses a valid `YYYY-MM-DD` `completion_date`, and keeps `task_id`, `user_id`, and `completion_date` immutable on updates.
5. No unknown/shadow fields are allowed on creates (`hasOnly`) or updates (`affectedKeys().hasOnly(...)`).
6. No unauthenticated or unverified-email reads/writes are permitted anywhere; global catch-all denies everything by default.

## Adversarial Payloads ("Dirty Dozen")
1. **Cross-tenant read**: User B attempts `GET /users/{userA}/tasks/t1` → `PERMISSION_DENIED`.
2. **Cross-tenant list**: User B attempts `LIST /users/{userA}/completions` → `PERMISSION_DENIED`.
3. **Unverified email write**: Token with `email_verified: false` writes a task → `PERMISSION_DENIED`.
4. **Owner spoofing**: User A creates task with `user_id: userB` → `PERMISSION_DENIED`.
5. **Shadow field injection (create)**: Task create includes `isAdmin: true` → `PERMISSION_DENIED`.
6. **Shadow field injection (update)**: Task update adds `role: 'superadmin'` → `PERMISSION_DENIED`.
7. **ID poisoning**: Task created with 300-char or invalid-char ID (`../bad`) → `PERMISSION_DENIED`.
8. **Title exhaustion**: Task title with 10,000 characters → `PERMISSION_DENIED`.
9. **Immutable owner mutation**: Update attempts to change `user_id` or `created_at` → `PERMISSION_DENIED`.
10. **Orphan completion**: Completion created pointing to non-existent `task_id` → `PERMISSION_DENIED`.
11. **Malformed date key**: Completion created with `completion_date: "12/25/2026"` → `PERMISSION_DENIED`.
12. **Out-of-bounds preference**: `widget_opacity: 5.0` or `blur_intensity: -10` → `PERMISSION_DENIED`.
