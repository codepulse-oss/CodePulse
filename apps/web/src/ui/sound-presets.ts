export type SoundFxPreset = 'chime' | 'pop' | 'bell' | 'ping' | 'drop' | 'glass' | 'alert';

export type SoundFxEvent = 'started' | 'done' | 'issue' | 'error' | 'tour';

export interface SoundFxPresetMeta {
  id: SoundFxPreset;
  label: string;
  file: string;
  previewEvent: SoundFxEvent;
}

export const SOUND_FX_PRESETS: SoundFxPresetMeta[] = [
  { id: 'chime', label: 'Chime', file: 'sounds/chime.mp3', previewEvent: 'done' },
  { id: 'pop', label: 'Pop', file: 'sounds/pop.mp3', previewEvent: 'done' },
  { id: 'bell', label: 'Bell', file: 'sounds/bell.mp3', previewEvent: 'done' },
  { id: 'ping', label: 'Ping', file: 'sounds/ping.mp3', previewEvent: 'done' },
  { id: 'drop', label: 'Drop', file: 'sounds/drop.mp3', previewEvent: 'done' },
  { id: 'glass', label: 'Glass', file: 'sounds/glass.mp3', previewEvent: 'done' },
  { id: 'alert', label: 'Alert', file: 'sounds/alert.mp3', previewEvent: 'issue' }
];

const LEGACY_ALIAS_MAP: Record<string, SoundFxPreset> = {
  raindrop: 'drop',
  tactile: 'pop',
  analog: 'chime',
  sonar: 'ping',
  studio: 'chime',
  arcade: 'pop',
  marimba: 'chime',
  'clown-wah': 'alert',
  'rubber-duck': 'pop',
  'cringe-boom': 'alert',
  'ghost-theremin': 'ping',
  'horror-sting': 'alert',
  'ufo-warp': 'ping'
};

export function normalizeSoundPreset(raw?: string): SoundFxPreset {
  const clean = String(raw || '').trim();
  if (SOUND_FX_PRESETS.some((p) => p.id === clean)) {
    return clean as SoundFxPreset;
  }
  if (clean in LEGACY_ALIAS_MAP) {
    return LEGACY_ALIAS_MAP[clean]!;
  }
  return 'chime';
}
