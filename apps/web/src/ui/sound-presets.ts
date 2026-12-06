export type SoundFxPreset =
  | 'marimba'
  | 'raindrop'
  | 'tactile'
  | 'analog'
  | 'clown-wah'
  | 'rubber-duck'
  | 'cringe-boom'
  | 'ghost-theremin'
  | 'horror-sting'
  | 'ufo-warp'
  | 'chime'
  | 'glass'
  | 'sonar'
  | 'studio'
  | 'arcade';

export type SoundFxEvent = 'started' | 'done' | 'issue' | 'error' | 'tour';

export interface SoundFxPresetMeta {
  id: SoundFxPreset;
  family: 'studio' | 'comedy' | 'creepy';
  label: string;
  previewEvent: SoundFxEvent;
}

export const SOUND_FX_PRESETS: SoundFxPresetMeta[] = [
  { id: 'marimba', family: 'studio', label: 'Warm Wood Marimba (Default)', previewEvent: 'done' },
  { id: 'raindrop', family: 'studio', label: 'Soft Raindrop Glass', previewEvent: 'done' },
  { id: 'tactile', family: 'studio', label: 'Minimal Tactile Click', previewEvent: 'done' },
  { id: 'analog', family: 'studio', label: 'Warm Analog Chime', previewEvent: 'done' },
  { id: 'clown-wah', family: 'comedy', label: 'Clown Wah-Wah Fail', previewEvent: 'issue' },
  { id: 'rubber-duck', family: 'comedy', label: 'Rubber Duck Quack', previewEvent: 'issue' },
  { id: 'cringe-boom', family: 'comedy', label: 'Cringe Vine Boom & Kazoo', previewEvent: 'issue' },
  { id: 'ghost-theremin', family: 'creepy', label: 'Haunted Ghost Theremin', previewEvent: 'issue' },
  { id: 'horror-sting', family: 'creepy', label: 'Horror Jumpscare Sting', previewEvent: 'issue' },
  { id: 'ufo-warp', family: 'creepy', label: 'Alien UFO Glitch Warp', previewEvent: 'done' }
];

const LEGACY_ALIAS_MAP: Record<string, SoundFxPreset> = {
  chime: 'marimba',
  glass: 'raindrop',
  studio: 'analog',
  sonar: 'ghost-theremin',
  arcade: 'tactile'
};

export function normalizeSoundPreset(raw?: string): SoundFxPreset {
  const clean = String(raw || '').trim();
  if (SOUND_FX_PRESETS.some((p) => p.id === clean)) {
    return clean as SoundFxPreset;
  }
  if (clean in LEGACY_ALIAS_MAP) {
    return LEGACY_ALIAS_MAP[clean]!;
  }
  return 'marimba';
}
