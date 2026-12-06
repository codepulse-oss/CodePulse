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
  preset: 'marimba',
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
let sharedAudioCtx: AudioContext | null = null;
let sharedReverbBuffer: AudioBuffer | null = null;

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

function getOrBuildRoomImpulse(ctx: AudioContext): AudioBuffer {
  if (sharedReverbBuffer && sharedReverbBuffer.sampleRate === ctx.sampleRate) {
    return sharedReverbBuffer;
  }
  const duration = 0.16;
  const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 2.8);
      data[i] = (Math.random() * 2 - 1) * env * 0.28;
    }
  }
  sharedReverbBuffer = buf;
  return buf;
}

function createMasterBus(ctx: AudioContext, cutoffHz: number): GainNode {
  const dry = ctx.createGain();
  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.value = cutoffHz;
  lpf.Q.value = 0.6;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 18;
  comp.ratio.value = 3;

  const wet = ctx.createGain();
  wet.gain.value = 0.16;
  const convolver = ctx.createConvolver();
  convolver.buffer = getOrBuildRoomImpulse(ctx);

  dry.connect(lpf);
  lpf.connect(comp);
  lpf.connect(convolver);
  convolver.connect(wet);
  wet.connect(comp);
  comp.connect(ctx.destination);
  return dry;
}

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

function scheduleWarmVoice(
  ctx: AudioContext,
  bus: GainNode,
  opts: {
    freq: number;
    endFreq?: number;
    delay: number;
    dur: number;
    gain: number;
    wave?: OscillatorType;
    overtoneRatio?: number;
    overtoneGain?: number;
    attack?: number;
  }
): void {
  const t0 = ctx.currentTime + opts.delay;
  const att = opts.attack ?? 0.012;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = opts.wave ?? 'sine';
  osc.frequency.setValueAtTime(opts.freq, t0);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, opts.endFreq), t0 + opts.dur * 0.85);
  }
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.001, opts.gain), t0 + att);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
  osc.connect(amp);
  amp.connect(bus);
  osc.start(t0);
  osc.stop(t0 + opts.dur + 0.03);

  if (opts.overtoneRatio && (opts.overtoneGain ?? 0) > 0) {
    const ov = ctx.createOscillator();
    const ovGain = ctx.createGain();
    ov.type = 'sine';
    ov.frequency.setValueAtTime(opts.freq * opts.overtoneRatio, t0);
    ovGain.gain.setValueAtTime(0.0001, t0);
    ovGain.gain.exponentialRampToValueAtTime(opts.gain * (opts.overtoneGain ?? 0.25), t0 + att * 0.8);
    ovGain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur * 0.48);
    ov.connect(ovGain);
    ovGain.connect(bus);
    ov.start(t0);
    ov.stop(t0 + opts.dur * 0.55);
  }
}

function scheduleFeltNoisePop(ctx: AudioContext, bus: GainNode, delay: number, centerHz: number, gainLevel: number, durSec = 0.045): void {
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * durSec));
  const noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(centerHz, t0);
  bp.Q.value = 1.6;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gainLevel, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
  src.connect(bp);
  bp.connect(g);
  g.connect(bus);
  src.start(t0);
  src.stop(t0 + durSec + 0.01);
}

function playPresetSynthesis(ctx: AudioContext, preset: SoundFxPreset, ev: SoundFxEvent, level: number): void {
  const p = normalizeSoundPreset(preset);

  // Subtle acoustic felt pop for Spotlight Tour steps (zero harsh ticks!)
  if (ev === 'tour') {
    const bus = createMasterBus(ctx, 1800);
    scheduleFeltNoisePop(ctx, bus, 0, 920, level * 0.35, 0.035);
    scheduleWarmVoice(ctx, bus, { freq: 240, endFreq: 170, delay: 0, dur: 0.045, gain: level * 0.28, wave: 'sine', attack: 0.004 });
    return;
  }

  // Comedy / Funny / Cringe presets
  if (p === 'clown-wah') {
    const bus = createMasterBus(ctx, 2100);
    if (ev === 'done') {
      scheduleWarmVoice(ctx, bus, { freq: 260, endFreq: 520, delay: 0, dur: 0.14, gain: level * 0.65, wave: 'triangle' });
      scheduleWarmVoice(ctx, bus, { freq: 392, endFreq: 784, delay: 0.12, dur: 0.22, gain: level * 0.7, wave: 'triangle' });
      return;
    }
    const notes = ev === 'started' ? [349.23, 311.13] : [311.13, 293.66, 277.18, 261.63];
    notes.forEach((f, idx) => {
      const delay = idx * 0.21;
      const dur = idx === notes.length - 1 ? 0.45 : 0.19;
      const osc = ctx.createOscillator();
      const bpf = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const t0 = ctx.currentTime + delay;
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t0);
      if (idx === notes.length - 1) {
        osc.frequency.exponentialRampToValueAtTime(f * 0.84, t0 + dur * 0.9);
      }
      bpf.type = 'bandpass';
      bpf.frequency.setValueAtTime(380, t0);
      bpf.frequency.exponentialRampToValueAtTime(980, t0 + 0.08);
      bpf.frequency.exponentialRampToValueAtTime(300, t0 + dur);
      bpf.Q.value = 3.2;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(level * 0.65, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(bpf);
      bpf.connect(gain);
      gain.connect(bus);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    });
    return;
  }

  if (p === 'rubber-duck') {
    const bus = createMasterBus(ctx, 2500);
    const quacks = ev === 'done' ? [0, 0.16] : [0, 0.16, 0.34];
    quacks.forEach((d, idx) => {
      const t0 = ctx.currentTime + d;
      const dur = idx === quacks.length - 1 ? 0.2 : 0.13;
      const osc = ctx.createOscillator();
      const f1 = ctx.createBiquadFilter();
      const f2 = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(ev === 'done' ? 370 : 320, t0);
      osc.frequency.exponentialRampToValueAtTime(215, t0 + dur);
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(1050, t0);
      f1.Q.value = 4.2;
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(1650, t0);
      f2.Q.value = 5.0;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(level * 0.72, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(f1);
      osc.connect(f2);
      f1.connect(g);
      f2.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    });
    return;
  }

  if (p === 'cringe-boom') {
    const bus = createMasterBus(ctx, 1950);
    // Deep sub-bass Vine boom thud
    scheduleWarmVoice(ctx, bus, { freq: 118, endFreq: 38, delay: 0, dur: 0.42, gain: level * 0.95, wave: 'sine', attack: 0.006 });
    scheduleFeltNoisePop(ctx, bus, 0, 260, level * 0.5, 0.055);
    if (ev !== 'started') {
      // Comedic warm kazoo glide
      scheduleWarmVoice(ctx, bus, { freq: ev === 'done' ? 392 : 293.66, endFreq: ev === 'done' ? 587.33 : 196, delay: 0.14, dur: 0.28, gain: level * 0.45, wave: 'triangle', overtoneRatio: 2, overtoneGain: 0.35 });
    }
    return;
  }

  // Creepy / Horror / Weird presets
  if (p === 'ghost-theremin') {
    const bus = createMasterBus(ctx, 2100);
    const t0 = ctx.currentTime;
    const baseFreq = ev === 'done' ? 440 : 392;
    const endFreq = ev === 'done' ? 659.25 : 277.18;
    const dur = 0.56;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const amp = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur * 0.9);
    lfo.frequency.value = 6.2;
    lfoGain.gain.value = 14;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(level * 0.6, t0 + 0.09);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp);
    amp.connect(bus);
    lfo.start(t0);
    osc.start(t0);
    lfo.stop(t0 + dur + 0.03);
    osc.stop(t0 + dur + 0.03);
    scheduleFeltNoisePop(ctx, bus, 0.04, 620, level * 0.22, 0.24);
    return;
  }

  if (p === 'horror-sting') {
    const bus = createMasterBus(ctx, 2600);
    const cluster = ev === 'done' ? [349.23, 440, 523.25] : [370, 392, 740];
    cluster.forEach((f, idx) => {
      scheduleWarmVoice(ctx, bus, {
        freq: f,
        endFreq: ev === 'done' ? f * 1.02 : f * 0.94,
        delay: idx * 0.035,
        dur: 0.48,
        gain: level * 0.45,
        wave: 'triangle',
        overtoneRatio: 1.5,
        overtoneGain: 0.2,
        attack: 0.02
      });
    });
    return;
  }

  if (p === 'ufo-warp') {
    const bus = createMasterBus(ctx, 2800);
    const sweeps = ev === 'done' ? [320, 640, 480, 960] : [640, 320, 520, 210];
    sweeps.forEach((f, i) => {
      scheduleWarmVoice(ctx, bus, {
        freq: f,
        endFreq: i % 2 === 0 ? f * 1.45 : f * 0.68,
        delay: i * 0.09,
        dur: 0.14,
        gain: level * 0.5,
        wave: 'sine',
        overtoneRatio: 2.02,
        overtoneGain: 0.3
      });
    });
    return;
  }

  // Studio & Natural Tactile Presets (Default warm wood marimba, raindrop, minimal tactile, warm analog)
  const bus = createMasterBus(ctx, p === 'raindrop' ? 2500 : 1950);

  if (p === 'tactile') {
    const notes = ev === 'done' ? [392, 587.33] : ev === 'started' ? [330] : [261.63, 196];
    notes.forEach((f, i) => {
      scheduleFeltNoisePop(ctx, bus, i * 0.075, 1100, level * 0.42, 0.035);
      scheduleWarmVoice(ctx, bus, { freq: f, endFreq: f * 0.78, delay: i * 0.075, dur: 0.085, gain: level * 0.55, wave: 'sine', attack: 0.005 });
    });
    return;
  }

  if (p === 'raindrop') {
    const drops =
      ev === 'started'
        ? [440, 587.33]
        : ev === 'done'
          ? [523.25, 659.25, 783.99, 1046.5]
          : [493.88, 369.99];
    drops.forEach((f, i) => {
      scheduleWarmVoice(ctx, bus, {
        freq: f * 0.86,
        endFreq: f,
        delay: i * 0.09,
        dur: i === drops.length - 1 ? 0.34 : 0.18,
        gain: level * 0.62,
        wave: 'sine',
        overtoneRatio: 2.5,
        overtoneGain: 0.18,
        attack: 0.008
      });
    });
    return;
  }

  if (p === 'analog') {
    const chords =
      ev === 'started'
        ? [440, 554.37]
        : ev === 'done'
          ? [440, 554.37, 659.25]
          : ev === 'issue'
            ? [392, 349.23]
            : [311.13, 233.08];
    chords.forEach((f, i) => {
      scheduleWarmVoice(ctx, bus, {
        freq: f,
        delay: i * 0.085,
        dur: i === chords.length - 1 ? 0.34 : 0.2,
        gain: level * 0.62,
        wave: 'triangle',
        overtoneRatio: 2,
        overtoneGain: 0.22,
        attack: 0.015
      });
    });
    return;
  }

  // Default: 'marimba' — Warm physical-modeled wood bar resonance (fundamental + 3.98x woody bar overtone + soft mallet transient)
  const seq =
    ev === 'started'
      ? [392, 523.25]
      : ev === 'done'
        ? [392, 493.88, 587.33, 783.99]
        : ev === 'issue'
          ? [392, 311.13]
          : [293.66, 220];
  seq.forEach((f, i) => {
    const delay = i * 0.085;
    scheduleFeltNoisePop(ctx, bus, delay, 780, level * 0.25, 0.028);
    scheduleWarmVoice(ctx, bus, {
      freq: f,
      delay,
      dur: i === seq.length - 1 ? 0.32 : 0.19,
      gain: level * 0.68,
      wave: 'sine',
      overtoneRatio: 3.98,
      overtoneGain: 0.22,
      attack: 0.006
    });
  });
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

  const ctx = ensureAudioContext();
  if (!ctx) return false;

  try {
    const level = Math.max(0.03, Math.min(0.42, (cfg.volume / 100) * 0.32));
    playPresetSynthesis(ctx, cfg.preset, ev, level);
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
