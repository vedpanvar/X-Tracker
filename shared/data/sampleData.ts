import type { UserPreferences } from '../models/types.ts';
import { DEFAULT_WIDGET_OPACITY } from '../validation/taskValidation.ts';

export const LOCAL_PREVIEW_USER_ID = 'local-preview-user';

export function createDefaultPreferences(timezone: string): UserPreferences {
  return {
    user_id: LOCAL_PREVIEW_USER_ID,
    theme: 'dark',
    widget_opacity: DEFAULT_WIDGET_OPACITY,
    blur_intensity: 22,
    widget_size: 'standard',
    compact_mode: true,
    backdrop: 'alpine',
    timezone,
    updated_at: new Date().toISOString(),
  };
}
