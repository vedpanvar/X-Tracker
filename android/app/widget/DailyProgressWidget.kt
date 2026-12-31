package app.dailyprogress.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextDecoration
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider

/**
 * Starter Jetpack Glance AppWidget scaffold (Phase 7).
 * Mirrors the shared Task + DailyCompletion model used by the web and Tauri apps.
 * Requires an Android Studio / Gradle project to compile and deploy.
 */
data class WidgetTaskItem(
    val id: String,
    val title: String,
    val isCompleted: Boolean,
)

object WidgetKeys {
    val TaskId = ActionParameters.Key<String>("task_id")
}

class ToggleTaskAction : ActionCallback {
    override suspend fun onAction(
        context: Context,
        glanceId: GlanceId,
        parameters: ActionParameters,
    ) {
        val taskId = parameters[WidgetKeys.TaskId] ?: return
        // Phase 7 implementation:
        // 1. Update local Room database immediately (optimistic UI).
        // 2. Refresh Glance widget state immediately.
        // 3. Enqueue WorkManager sync worker with exponential backoff to Firebase Firestore.
        DailyProgressWidget().update(context, glanceId)
    }
}

class DailyProgressWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val sampleItems = listOf(
            WidgetTaskItem("1", "DSA practice — 2 graph problems", true),
            WidgetTaskItem("2", "Draft sync engine notes", false),
            WidgetTaskItem("3", "Morning walk & mobility", true),
        )

        provideContent {
            DailyProgressWidgetContent(
                percentage = 67,
                remainingCount = 1,
                items = sampleItems,
            )
        }
    }
}

@Composable
private fun DailyProgressWidgetContent(
    percentage: Int,
    remainingCount: Int,
    items: List<WidgetTaskItem>,
) {
    val glassSurface = Color(0x8A161B20)
    val mainText = ColorProvider(Color(0xFFF5F5F5))
    val mutedText = ColorProvider(Color(0xFFA1A1AA))
    val accentSage = ColorProvider(Color(0xFF8BDBA5))

    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .background(glassSurface)
            .cornerRadius(20.dp)
            .padding(14.dp),
    ) {
        Row(
            modifier = GlanceModifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(
                    text = "Today",
                    style = TextStyle(color = mainText, fontSize = 15.sp, fontWeight = FontWeight.Bold),
                )
                Text(
                    text = "$remainingCount remaining",
                    style = TextStyle(color = mutedText, fontSize = 11.sp),
                )
            }
            Text(
                text = "$percentage%",
                style = TextStyle(color = accentSage, fontSize = 18.sp, fontWeight = FontWeight.Bold),
            )
        }

        Spacer(modifier = GlanceModifier.height(10.dp))

        LazyColumn {
            items(items) { item ->
                Row(
                    modifier = GlanceModifier
                        .fillMaxWidth()
                        .padding(vertical = 5.dp)
                        .clickable(
                            actionRunCallback<ToggleTaskAction>(
                                parameters = actionParametersOf(WidgetKeys.TaskId to item.id),
                            ),
                        ),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = if (item.isCompleted) "✓" else "○",
                        style = TextStyle(
                            color = if (item.isCompleted) accentSage else mutedText,
                            fontSize = 14.sp,
                        ),
                    )
                    Spacer(modifier = GlanceModifier.width(8.dp))
                    Text(
                        text = item.title,
                        style = TextStyle(
                            color = if (item.isCompleted) mutedText else mainText,
                            fontSize = 13.sp,
                            textDecoration = if (item.isCompleted) TextDecoration.LineThrough else TextDecoration.None,
                        ),
                        maxLines = 1,
                    )
                }
            }
        }
    }
}
