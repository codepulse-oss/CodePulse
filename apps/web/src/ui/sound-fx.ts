import {
  SOUND_FX_PRESETS,
  normalizeSoundPreset,
  type SoundFxEvent,
  type SoundFxPreset,
  type SoundFxPresetMeta
} from './sound-presets';

export { SOUND_FX_PRESETS, normalizeSoundPreset, type SoundFxEvent, type SoundFxPreset, type SoundFxPresetMeta };

export type NotificationPopupEvent = 'started' | 'done' | 'issue' | 'error' | 'pr_detected' | 'autofix_ready';

export interface SoundFxConfig {
  enabled: boolean;
  desktopNotifications?: boolean;
  preset: SoundFxPreset;
  volume: number; // 0-100
  focusGuard: boolean;
  muteTourClicks?: boolean;
  events: Record<SoundFxEvent, boolean>;
  popupEvents?: Record<NotificationPopupEvent, boolean>;
}

const STORAGE_KEY = 'codepulse_sound_fx';

const DEFAULT_POPUP_EVENTS: Record<NotificationPopupEvent, boolean> = {
  started: false,
  done: true,
  issue: true,
  error: true,
  pr_detected: true,
  autofix_ready: true
};

const DEFAULT_CONFIG: SoundFxConfig = {
  enabled: true,
  desktopNotifications: true,
  preset: 'chime',
  volume: 65,
  focusGuard: false,
  muteTourClicks: false,
  events: {
    started: true,
    done: true,
    issue: true,
    error: true,
    pr_detected: true,
    autofix_ready: true,
    tour: true
  },
  popupEvents: { ...DEFAULT_POPUP_EVENTS }
};

let currentConfig: SoundFxConfig = loadSoundFxConfig();
let activeAudioEl: HTMLAudioElement | null = null;
const audioBufferCache = new Map<string, string>();

export function loadSoundFxConfig(): SoundFxConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_CONFIG,
        events: { ...DEFAULT_CONFIG.events },
        popupEvents: { ...DEFAULT_POPUP_EVENTS }
      };
    }
    const parsed = JSON.parse(raw) as Partial<SoundFxConfig>;
    return {
      enabled: parsed.enabled ?? DEFAULT_CONFIG.enabled,
      desktopNotifications: parsed.desktopNotifications ?? DEFAULT_CONFIG.desktopNotifications,
      preset: normalizeSoundPreset(parsed.preset),
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(100, parsed.volume)) : DEFAULT_CONFIG.volume,
      focusGuard: Boolean(parsed.focusGuard),
      muteTourClicks: Boolean(parsed.muteTourClicks),
      events: {
        ...DEFAULT_CONFIG.events,
        ...(parsed.events ?? {}),
        ...(parsed.muteTourClicks !== undefined ? { tour: !parsed.muteTourClicks } : {})
      },
      popupEvents: {
        ...DEFAULT_POPUP_EVENTS,
        ...(parsed.popupEvents ?? {})
      }
    };
  } catch {
    return {
      ...DEFAULT_CONFIG,
      events: { ...DEFAULT_CONFIG.events },
      popupEvents: { ...DEFAULT_POPUP_EVENTS }
    };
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
  const nextPopupEvents = {
    ...DEFAULT_POPUP_EVENTS,
    ...(currentConfig.popupEvents ?? {}),
    ...(patch.popupEvents ?? {})
  };
  if (patch.muteTourClicks !== undefined) {
    nextEvents.tour = !patch.muteTourClicks;
  }
  currentConfig = {
    ...currentConfig,
    ...patch,
    desktopNotifications:
      patch.desktopNotifications !== undefined
        ? Boolean(patch.desktopNotifications)
        : currentConfig.desktopNotifications !== false,
    preset: patch.preset !== undefined ? normalizeSoundPreset(patch.preset) : currentConfig.preset,
    muteTourClicks: patch.muteTourClicks !== undefined ? Boolean(patch.muteTourClicks) : !nextEvents.tour,
    events: nextEvents,
    popupEvents: nextPopupEvents
  };
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentConfig));
    } catch {
      // Ignore private-mode storage quotas
    }
  }
  return currentConfig;
}

function resolveSoundFileForEvent(preset: SoundFxPreset, ev: SoundFxEvent, forcePreview: boolean): string {
  if (ev === 'tour' && !forcePreview) return 'sounds/tour.mp3';
  if (ev === 'error' && !forcePreview) return 'sounds/alert.mp3';
  const meta = SOUND_FX_PRESETS.find((p) => p.id === preset) ?? SOUND_FX_PRESETS[0]!;
  return meta.file;
}

export function playSoundFx(ev: SoundFxEvent, opts: { forcePreview?: boolean } = {}): boolean {
  const cfg = currentConfig;
  if (!cfg.enabled) return false;
  if (!opts.forcePreview) {
    if (cfg.events[ev] === false) return false;
    if (ev === 'tour' && cfg.muteTourClicks) return false;
    if (cfg.focusGuard && typeof document !== 'undefined' && document.hasFocus()) {
      return false;
    }
  }
  if (typeof Audio === 'undefined' || typeof window === 'undefined') return false;

  const relFile = resolveSoundFileForEvent(normalizeSoundPreset(cfg.preset), ev, Boolean(opts.forcePreview));
  const resolvedUrl =
    audioBufferCache.get(relFile) ?? new URL(relFile, window.location.href).toString();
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

export function notifyWorkspaceEvent(opts: {
  event: NotificationPopupEvent;
  title: string;
  body: string;
  flash?: boolean;
}): void {
  const cfg = currentConfig;
  playSoundFx(opts.event);

  const g = globalThis as unknown as {
    codepulseDesktop?: {
      flashFrame?: (flag: boolean) => Promise<void>;
      showNotification?: (title: string, body: string) => Promise<boolean>;
    };
  };
  const unfocused = typeof document !== 'undefined' ? !document.hasFocus() : true;
  if (opts.flash && g.codepulseDesktop?.flashFrame && unfocused) {
    void g.codepulseDesktop.flashFrame(true);
  }
  const allowPopup =
    cfg.desktopNotifications !== false &&
    (cfg.popupEvents?.[opts.event] ?? DEFAULT_POPUP_EVENTS[opts.event]) &&
    (!cfg.focusGuard || unfocused);
  if (!allowPopup) return;

  if (g.codepulseDesktop?.showNotification) {
    void g.codepulseDesktop.showNotification(opts.title, opts.body);
  } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && unfocused) {
    try {
      new Notification(opts.title, { body: opts.body });
    } catch {
      // Ignore restricted notification contexts
    }
  }
}

export function triggerDesktopOrBrowserOutcomeFeedback(opts: {
  status: 'completed' | 'failed';
  repoName: string;
  mode: string;
  blockers?: number;
}): void {
  const event: NotificationPopupEvent =
    opts.status === 'failed' ? 'error' : (opts.blockers ?? 0) > 0 ? 'issue' : 'done';
  const title = `CodePulse ${opts.status === 'failed' ? 'Failed' : 'Completed'}: ${opts.repoName}`;
  const body =
    opts.status === 'failed'
      ? `${opts.mode} scan ended with an error.`
      : `${opts.mode} finished (${opts.blockers ?? 0} blocker(s)).`;
  notifyWorkspaceEvent({ event, title, body, flash: true });
}
