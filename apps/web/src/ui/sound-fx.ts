export type SoundFxPreset = 'chime' | 'arcade' | 'sonar' | 'studio' | 'glass';
export type SoundFxEvent = 'started' | 'done' | 'issue' | 'error' | 'tour';

export interface SoundFxConfig {
  enabled: boolean;
  preset: SoundFxPreset;
  volume: number; // 0-100
  focusGuard: boolean;
  events: Record<SoundFxEvent, boolean>;
}

const STORAGE_KEY = 'codepulse_sound_fx';

const DEFAULT_CONFIG: SoundFxConfig = {
  enabled: true,
  preset: 'chime',
  volume: 65,
  focusGuard: false,
  events: {
    started: true,
    done: true,
    issue: true,
    error: true,
    tour: true
  }
};

let currentConfig: SoundFxConfig = loadSoundFxConfig();
let sharedAudioCtx: AudioContext | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

export function loadSoundFxConfig(): SoundFxConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG, events: { ...DEFAULT_CONFIG.events } };
    const parsed = JSON.parse(raw) as Partial<SoundFxConfig>;
    return {
      enabled: parsed.enabled ?? DEFAULT_CONFIG.enabled,
      preset: (['chime', 'arcade', 'sonar', 'studio', 'glass'].includes(String(parsed.preset)) ? parsed.preset : 'chime') as SoundFxPreset,
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(100, parsed.volume)) : DEFAULT_CONFIG.volume,
      focusGuard: Boolean(parsed.focusGuard),
      events: {
        ...DEFAULT_CONFIG.events,
        ...(parsed.events ?? {})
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
  currentConfig = {
    ...currentConfig,
    ...patch,
    events: {
      ...currentConfig.events,
      ...(patch.events ?? {})
    }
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

interface ToneNote {
  freq: number;
  durationSec: number;
  delaySec: number;
  type: OscillatorType;
}

function getNotesForEvent(preset: SoundFxPreset, ev: SoundFxEvent): ToneNote[] {
  const wave: OscillatorType =
    preset === 'arcade'
      ? 'square'
      : preset === 'sonar'
        ? 'sine'
        : preset === 'studio'
          ? 'triangle'
          : preset === 'glass'
            ? 'sine'
            : 'triangle';

  switch (ev) {
    case 'started':
      return preset === 'arcade'
        ? [{ freq: 440, durationSec: 0.08, delaySec: 0, type: wave }, { freq: 660, durationSec: 0.1, delaySec: 0.07, type: wave }]
        : [{ freq: 523.25, durationSec: 0.11, delaySec: 0, type: wave }, { freq: 659.25, durationSec: 0.14, delaySec: 0.09, type: wave }];
    case 'done':
      if (preset === 'glass') {
        return [
          { freq: 587.33, durationSec: 0.16, delaySec: 0, type: 'sine' },
          { freq: 880, durationSec: 0.2, delaySec: 0.09, type: 'sine' },
          { freq: 1174.66, durationSec: 0.26, delaySec: 0.18, type: 'sine' }
        ];
      }
      if (preset === 'sonar') {
        return [
          { freq: 528, durationSec: 0.22, delaySec: 0, type: 'sine' },
          { freq: 792, durationSec: 0.3, delaySec: 0.14, type: 'sine' }
        ];
      }
      return [
        { freq: 523.25, durationSec: 0.12, delaySec: 0, type: wave },
        { freq: 659.25, durationSec: 0.12, delaySec: 0.08, type: wave },
        { freq: 783.99, durationSec: 0.24, delaySec: 0.16, type: wave }
      ];
    case 'issue':
      return [
        { freq: 440, durationSec: 0.14, delaySec: 0, type: wave },
        { freq: 392, durationSec: 0.2, delaySec: 0.14, type: wave }
      ];
    case 'error':
      return [
        { freq: 311.13, durationSec: 0.14, delaySec: 0, type: wave === 'sine' ? 'sawtooth' : wave },
        { freq: 233.08, durationSec: 0.24, delaySec: 0.15, type: wave === 'sine' ? 'sawtooth' : wave }
      ];
    case 'tour':
      return [{ freq: 740, durationSec: 0.07, delaySec: 0, type: 'sine' }];
  }
}

export function playSoundFx(ev: SoundFxEvent, opts: { forcePreview?: boolean } = {}): boolean {
  const cfg = currentConfig;
  if (!opts.forcePreview) {
    if (!cfg.enabled || cfg.volume <= 0 || !cfg.events[ev]) return false;
    if (cfg.focusGuard && typeof document !== 'undefined' && document.hasFocus()) {
      return false;
    }
  }

  const ctx = ensureAudioContext();
  if (!ctx) return false;

  try {
    const notes = getNotesForEvent(cfg.preset, ev);
    const gainBase = Math.max(0.01, Math.min(0.35, (cfg.volume / 100) * 0.25));
    const now = ctx.currentTime;
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, now + note.delaySec);
      gain.gain.setValueAtTime(0.0001, now + note.delaySec);
      gain.gain.exponentialRampToValueAtTime(gainBase, now + note.delaySec + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.delaySec + note.durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.delaySec);
      osc.stop(now + note.delaySec + note.durationSec + 0.02);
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
