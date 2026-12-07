export type SoundFxPreset =
  | 'chime'
  | 'drop'
  | 'bell'
  | 'pop'
  | 'ping'
  | 'music-box'
  | 'power-up'
  | 'slide'
  | 'comedy-whack'
  | 'dramatic-boom'
  | 'evil-laugh'
  | 'sci-fi-comet'
  | 'alert';

export type SoundFxEvent = 'started' | 'done' | 'issue' | 'error' | 'pr_detected' | 'autofix_ready' | 'tour';

export interface SoundFxPresetMeta {
  id: SoundFxPreset;
  label: string;
  file: string;
  previewEvent: SoundFxEvent;
}

export const SOUND_FX_PRESETS: SoundFxPresetMeta[] = [
  { id: 'chime', label: 'Studio Chime', file: 'sounds/chime.mp3', previewEvent: 'done' },
  { id: 'drop', label: 'Crystal Drop', file: 'sounds/drop.mp3', previewEvent: 'done' },
  { id: 'bell', label: 'Glass Bell', file: 'sounds/bell.mp3', previewEvent: 'done' },
  { id: 'pop', label: 'Warm Pop', file: 'sounds/pop.mp3', previewEvent: 'done' },
  { id: 'ping', label: 'Subtle Pling', file: 'sounds/ping.mp3', previewEvent: 'done' },
  { id: 'music-box', label: 'Music Box', file: 'sounds/music-box.mp3', previewEvent: 'done' },
  { id: 'power-up', label: 'Power Up', file: 'sounds/power-up.mp3', previewEvent: 'done' },
  { id: 'slide', label: 'Playful Slide', file: 'sounds/slide.mp3', previewEvent: 'done' },
  { id: 'comedy-whack', label: 'Comedy Whack', file: 'sounds/comedy-whack.mp3', previewEvent: 'issue' },
  { id: 'dramatic-boom', label: 'Dramatic Boom', file: 'sounds/dramatic-boom.mp3', previewEvent: 'issue' },
  { id: 'evil-laugh', label: 'Evil Laugh', file: 'sounds/evil-laugh.mp3', previewEvent: 'issue' },
  { id: 'sci-fi-comet', label: 'Sci-Fi Sweep', file: 'sounds/sci-fi-comet.mp3', previewEvent: 'started' },
  { id: 'alert', label: 'Urgent Alert', file: 'sounds/alert.mp3', previewEvent: 'issue' }
];

const LEGACY_ALIAS_MAP: Record<string, SoundFxPreset> = {
  glass: 'bell',
  raindrop: 'drop',
  tactile: 'pop',
  analog: 'chime',
  sonar: 'ping',
  studio: 'chime',
  arcade: 'power-up',
  marimba: 'chime',
  'clown-wah': 'comedy-whack',
  'rubber-duck': 'slide',
  'cringe-boom': 'dramatic-boom',
  'ghost-theremin': 'evil-laugh',
  'horror-sting': 'alert',
  'ufo-warp': 'sci-fi-comet'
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
