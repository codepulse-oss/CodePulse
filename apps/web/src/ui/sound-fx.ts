import {
  SOUND_FX_PRESETS,
  normalizeSoundPreset,
  type SoundFxEvent,
  type SoundFxPreset,
  type SoundFxPresetMeta
} from './sound-presets';

export { SOUND_FX_PRESETS, normalizeSoundPreset, type SoundFxEvent, type SoundFxPreset, type SoundFxPresetMeta };

export interface SoundFxConfig {
  enabled: boolean;
  preset: SoundFxPreset;
  volume: number; // 0-100
  focusGuard: boolean;
  muteTourClicks?: boolean;
  events: Record<SoundFxEvent, boolean>;
}

const STORAGE_KEY = 'codepulse_sound_fx';

const DEFAULT_CONFIG: SoundFxConfig = {
  enabled: true,
  preset: 'chime',
  volume: 65,
  focusGuard: false,
  muteTourClicks: false,
  events: {
    started: true,
    done: true,
    issue: true,
    error: true,
    tour: true
  }
};

let currentConfig: SoundFxConfig = loadSoundFxConfig();
let activeAudioEl: HTMLAudioElement | null = null;
const audioBufferCache = new Map<string, string>();

export function loadSoundFxConfig(): SoundFxConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG, events: { ...DEFAULT_CONFIG.events } };
    const parsed = JSON.parse(raw) as Partial<SoundFxConfig>;
    return {
      enabled: parsed.enabled ?? DEFAULT_CONFIG.enabled,
      preset: normalizeSoundPreset(parsed.preset),
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(100, parsed.volume)) : DEFAULT_CONFIG.volume,
      focusGuard: Boolean(parsed.focusGuard),
      muteTourClicks: Boolean(parsed.muteTourClicks),
      events: {
        ...DEFAULT_CONFIG.events,
        ...(parsed.events ?? {}),
        ...(parsed.muteTourClicks !== undefined ? { tour: !parsed.muteTourClicks } : {})
      }
    };
  } catch {
    return { ...DEFAULT_CONFIG, events: { ...DEFAULT_CONFIG.events } };
  }
}

export function getSoundFxConfig(): SoundFxConfig {
  return currentConfig;
}

export function setSoundFxConfig(patch: Partial<SoundFxConfig>, persist = true): SoundFxConfig {
  const nextEvents = {
    ...currentConfig.events,
    ...(patch.events ?? {})
  };
  if (patch.muteTourClicks !== undefined) {
    nextEvents.tour = !patch.muteTourClicks;
  }
  currentConfig = {
    ...currentConfig,
    ...patch,
    preset: patch.preset !== undefined ? normalizeSoundPreset(patch.preset) : currentConfig.preset,
    muteTourClicks: patch.muteTourClicks !== undefined ? Boolean(patch.muteTourClicks) : !nextEvents.tour,
    events: nextEvents
  };
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentConfig));
    } catch {
      // ignore storage quota errors
    }
  }
  return currentConfig;
}

function resolveSoundFile(preset: SoundFxPreset, ev: SoundFxEvent, forcePreview: boolean): string {
  if (ev === 'tour' && !forcePreview) return 'sounds/tour.mp3';
  if (ev === 'error' && !forcePreview) return 'sounds/alert.mp3';
  const meta = SOUND_FX_PRESETS.find((p) => p.id === normalizeSoundPreset(preset)) ?? SOUND_FX_PRESETS[0]!;
  return meta.file;
}

export function playSoundFx(ev: SoundFxEvent, opts: { forcePreview?: boolean } = {}): boolean {
  const cfg = currentConfig;
  if (!opts.forcePreview) {
    if (!cfg.enabled || cfg.volume <= 0 || !cfg.events[ev]) return false;
    if (ev === 'tour' && cfg.muteTourClicks) return false;
    if (cfg.focusGuard && typeof document !== 'undefined' && document.hasFocus()) {
      return false;
    }
  }
  if (typeof Audio === 'undefined') return false;

  const relFile = resolveSoundFile(cfg.preset, ev, Boolean(opts.forcePreview));
  const resolvedUrl = audioBufferCache.get(relFile) || relFile;
  audioBufferCache.set(relFile, resolvedUrl);

  try {
    if (activeAudioEl && !activeAudioEl.paused) {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    }
    const audio = new Audio(resolvedUrl);
    audio.volume = Math.max(0, Math.min(1, (cfg.volume || 65) / 100));
    audio.playbackRate = ev === 'started' && !opts.forcePreview ? 1.06 : 1.0;
    activeAudioEl = audio;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      void playPromise.catch(() => undefined);
    }
    return true;
  } catch {
    return false;
  }
}

export function triggerDesktopOrBrowserOutcomeFeedback(opts: {
  status: 'completed' | 'failed';
  repoName: string;
  mode: string;
  blockers?: number;
}): void {
  const ev: SoundFxEvent = opts.status === 'failed' ? 'error' : (opts.blockers ?? 0) > 0 ? 'issue' : 'done';
  playSoundFx(ev);

  const g = globalThis as unknown as {
    codepulseDesktop?: {
      flashFrame?: (flag: boolean) => Promise<void>;
      showNotification?: (title: string, body: string) => Promise<boolean>;
    };
  };
  if (g.codepulseDesktop?.flashFrame && typeof document !== 'undefined' && !document.hasFocus()) {
    void g.codepulseDesktop.flashFrame(true);
  }
  const title = `CodePulse ${opts.status === 'failed' ? 'Failed' : 'Completed'}: ${opts.repoName}`;
  const body =
    opts.status === 'failed'
      ? `${opts.mode} scan ended with an error.`
      : `${opts.mode} finished (${opts.blockers ?? 0} blocker(s)).`;
  if (g.codepulseDesktop?.showNotification && typeof document !== 'undefined' && !document.hasFocus()) {
    void g.codepulseDesktop.showNotification(title, body);
  }
}
