import type { BackdropId } from '../../shared/models/types.ts';

export interface BackdropOption {
  id: BackdropId;
  label: string;
  imageUrl: string | null;
  fallbackGradient: string;
}

export const BACKDROP_OPTIONS: readonly BackdropOption[] = [
  {
    id: 'alpine',
    label: 'Alpine Dusk',
    imageUrl: '/src/assets/images/wallpaper_alpine_dusk_1798203579030.jpg',
    fallbackGradient:
      'radial-gradient(120% 90% at 20% 10%, #203138 0%, #10171b 55%, #0a0f12 100%)',
  },
  {
    id: 'architect',
    label: 'Obsidian Concrete',
    imageUrl: '/src/assets/images/wallpaper_obsidian_architect_1798203579751.jpg',
    fallbackGradient:
      'linear-gradient(135deg, #1f2428 0%, #121518 52%, #0c0e11 100%)',
  },
  {
    id: 'botanical',
    label: 'Cedar Mist',
    imageUrl: '/src/assets/images/wallpaper_botanical_mist_1798203580018.jpg',
    fallbackGradient:
      'radial-gradient(100% 80% at 75% 20%, #1d2c28 0%, #0e1413 60%, #090d0c 100%)',
  },
  {
    id: 'minimal',
    label: 'Minimal Slate',
    imageUrl: null,
    fallbackGradient:
      'radial-gradient(110% 85% at 50% 0%, #1f2a2d 0%, #101417 58%, #0a0d0f 100%)',
  },
] as const;

export function getBackdropOption(id: BackdropId): BackdropOption {
  return BACKDROP_OPTIONS.find((item) => item.id === id) ?? BACKDROP_OPTIONS[0];
}
