// SoundEngine — port of SoundEngine.swift.
// The 29 built-in sounds are Cue's own, synthesised at startup (BUILT_IN below).
// Default volume 0.12, slider range 0–0.2,
// exactly like the Mac player, and several sounds may overlap.
// A file of the user's own in the sounds folder (src-tauri/src/sounds.rs)
// replaces a sound; one that doesn't decode falls back to the built-in one.

import { Bridge } from "./bridge";

export const SOUND_NAMES = [
  "peek", "open", "close", "hover", "blip", "slap", "annoyed", "dizzy", "greet",
  "work", "finish", "error", "approval", "question", "approve", "gulp", "tick",
  "send", "love", "pop", "proud", "wink", "yawn", "attach", "think", "search",
  "rate", "sleep", "greeting",
] as const;

export type SoundName = (typeof SOUND_NAMES)[number];

/** One built-in sound: notes as [start Hz, end Hz, ms], played one after another. */
type Recipe = { wave: OscillatorType; notes: [number, number, number][] };
const R = (wave: OscillatorType, ...notes: [number, number, number][]): Recipe => ({ wave, notes });
const BUILT_IN: Record<SoundName, Recipe> = {
  peek: R("sine", [660, 880, 70]), open: R("sine", [520, 780, 90]), close: R("sine", [780, 520, 90]),
  hover: R("sine", [900, 900, 30]), blip: R("square", [700, 700, 40]), slap: R("triangle", [300, 120, 80]),
  annoyed: R("sawtooth", [260, 200, 160]), dizzy: R("sine", [600, 300, 120], [300, 600, 120]),
  greet: R("sine", [523, 523, 90], [784, 784, 140]), work: R("triangle", [440, 440, 50], [494, 494, 50]),
  finish: R("sine", [523, 523, 90], [659, 659, 90], [784, 784, 180]), error: R("square", [330, 220, 220]),
  approval: R("sine", [880, 880, 90], [660, 660, 90], [880, 880, 140]), question: R("sine", [660, 990, 160]),
  approve: R("sine", [660, 660, 60], [990, 990, 120]), gulp: R("sine", [500, 180, 110]),
  tick: R("square", [1200, 1200, 15]), send: R("sine", [600, 1200, 110]), love: R("sine", [784, 784, 100], [1047, 1047, 160]),
  pop: R("sine", [400, 900, 50]), proud: R("triangle", [523, 523, 80], [659, 659, 80], [1047, 1047, 200]),
  wink: R("sine", [1000, 1300, 60]), yawn: R("sine", [500, 250, 450]), attach: R("triangle", [700, 900, 70]),
  think: R("sine", [440, 470, 220]), search: R("sine", [700, 900, 80], [700, 900, 80]), rate: R("triangle", [880, 1100, 90]),
  sleep: R("sine", [400, 300, 300], [300, 220, 400]), greeting: R("sine", [392, 392, 120], [523, 523, 120], [659, 659, 120], [784, 784, 260]),
};

/** Renders a recipe into a buffer: each note glides start→end with a short fade in and out. */
function synth(ctx: BaseAudioContext, r: Recipe): AudioBuffer {
  const rate = ctx.sampleRate;
  const total = r.notes.reduce((s, n) => s + n[2], 0);
  const buf = ctx.createBuffer(1, Math.ceil((rate * total) / 1000), rate);
  const out = buf.getChannelData(0);
  let i = 0, phase = 0;
  for (const [f0, f1, ms] of r.notes) {
    const len = Math.floor((rate * ms) / 1000);
    for (let k = 0; k < len && i < out.length; k++, i++) {
      const t = k / len;
      phase += (2 * Math.PI * (f0 + (f1 - f0) * t)) / rate;
      const s = Math.sin(phase);
      const v = r.wave === "square" ? Math.sign(s) * 0.5 : r.wave === "triangle" ? (2 / Math.PI) * Math.asin(s) : r.wave === "sawtooth" ? ((phase / Math.PI) % 2) - 1 : s;
      out[i] = v * Math.min(1, k / (rate * 0.005), (len - k) / (rate * 0.02)); // 5 ms in, 20 ms out: no clicks
    }
  }
  return buf;
}

class SoundEngine {
  enabled = true;
  volume = 0.12;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private idleTimer: number | null = null;
  /** The sounds a file of the user's own replaces, as last loaded. */
  customized = new Set<string>();
  /** Sounds still playing, by name, so one can be faded out (the greeting). */
  private playing = new Map<string, Set<{ src: AudioBufferSourceNode; gain: GainNode }>>();

  /** Creates the context and decodes every WAV. Safe to call more than once. */
  preload(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      const master = ctx.createGain();
      master.gain.value = this.volume;
      master.connect(ctx.destination);
      this.master = master;
      await this.loadAll(ctx);
    })();
    return this.loading;
  }

  /** Reads the sounds folder again (Settings → Reload sounds). */
  async reload(): Promise<void> {
    await this.preload();
    if (this.ctx) await this.loadAll(this.ctx);
  }

  private async loadAll(ctx: AudioContext) {
    const own = new Set((await Bridge.customSounds(SOUND_NAMES)) ?? []);
    const customized = new Set<string>();
    await Promise.all(
      SOUND_NAMES.map(async (name) => {
        if (own.has(name)) {
          try {
            const bytes = await Bridge.customSound(name);
            if (bytes && bytes.byteLength > 0) {
              this.buffers.set(name, await ctx.decodeAudioData(bytes));
              customized.add(name);
              return;
            }
          } catch {
            /* not a format this webview decodes: the built-in sound stays */
          }
        }
        // Cue's own built-in sound, made here: no WAV files to ship or license.
        this.buffers.set(name, synth(ctx, BUILT_IN[name]));
      }),
    );
    this.customized = customized;
  }

  /** WebView2 can hand us a suspended context; call after any user input. */
  resume() {
    if (this.idleTimer != null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    void this.ctx?.resume();
  }

  /**
   * Called when the island goes quiet. A running AudioContext keeps an audio
   * thread and its render quantum alive even with nothing playing, which shows
   * up as a steady trickle of CPU on a machine that is supposed to be idle.
   *
   * The delay covers the tail of whatever just played — suspending mid-sound
   * would clip it — and `play()` resumes the context on its own.
   */
  idle() {
    if (!this.ctx || this.ctx.state !== "running" || this.idleTimer != null) return;
    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      void this.ctx?.suspend();
    }, 1500);
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(0.2, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
  }

  play(name: SoundName | string) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const master = this.master;
    const buf = this.buffers.get(name);
    if (!ctx || !master || !buf) return;
    if (this.idleTimer != null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (ctx.state === "suspended") void ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    src.connect(gain);
    gain.connect(master);
    const voice = { src, gain };
    let voices = this.playing.get(name);
    if (!voices) this.playing.set(name, (voices = new Set()));
    voices.add(voice);
    src.onended = () => {
      voices.delete(voice);
      gain.disconnect();
    };
    src.start();
  }

  /** Fades every playing copy of `name` to silence over `seconds`, then stops it. */
  fadeOut(name: string, seconds: number) {
    const ctx = this.ctx;
    const voices = this.playing.get(name);
    if (!ctx || !voices) return;
    const t = ctx.currentTime;
    for (const { src, gain } of voices) {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + seconds);
      try {
        src.stop(t + seconds);
      } catch {
        /* already stopped */
      }
    }
  }
}

export const Sound = new SoundEngine();
