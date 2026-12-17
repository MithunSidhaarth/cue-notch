// "Make it yours": which widgets Home shows, how see-through the notch is,
// Tock's colour, and the two announcements that can be switched off.

import { Bridge } from "./bridge";
import { State } from "./state";
import { hexToRGB } from "../avatar/tock";

export const WIDGETS = ["media", "today", "todo", "focus", "agents", "system"] as const;
export type Widget = (typeof WIDGETS)[number];

export const TOCK_COLORS = ["#FFB000", "#FF6B8B", "#4FD1A5", "#6FA8FF", "#B48CFF"] as const;

export const PRESETS = {
  college: [] as Widget[],
  work: ["agents"] as Widget[],
  coding: ["todo"] as Widget[],
};
export type Preset = keyof typeof PRESETS;

interface Saved {
  hidden: Widget[];
  /** How see-through the notch is, 0…60 percent. */
  glass: number;
  tock: string;
  downloads: boolean;
  earbuds: boolean;
}

const KEY = "cue.yours";
const DEFAULTS: Saved = { hidden: [], glass: 22, tock: TOCK_COLORS[0], downloads: true, earbuds: true };

export function sanitize(raw: unknown): Saved {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Saved>;
  return {
    hidden: Array.isArray(r.hidden) ? r.hidden.filter((x): x is Widget => (WIDGETS as readonly string[]).includes(x)) : [],
    glass: typeof r.glass === "number" && Number.isFinite(r.glass) ? Math.round(Math.min(60, Math.max(0, r.glass))) : DEFAULTS.glass,
    tock: typeof r.tock === "string" && /^#[0-9a-f]{6}$/i.test(r.tock) ? r.tock : DEFAULTS.tock,
    downloads: r.downloads !== false,
    earbuds: r.earbuds !== false,
  };
}

function load(): Saved {
  try {
    return sanitize(JSON.parse(window.localStorage?.getItem(KEY) ?? "null"));
  } catch {
    return { ...DEFAULTS };
  }
}

export const Yours = {
  ...load(),
  /** Tock's body colour, or null for the amber it is born with. */
  get rgb(): ReturnType<typeof hexToRGB> | null {
    return this.tock.toUpperCase() === TOCK_COLORS[0] ? null : hexToRGB(this.tock);
  },
  shows(w: Widget): boolean {
    return !this.hidden.includes(w);
  },
  set(patch: Partial<Saved>) {
    Object.assign(this, sanitize({ hidden: this.hidden, glass: this.glass, tock: this.tock, downloads: this.downloads, earbuds: this.earbuds, ...patch }));
    try {
      window.localStorage?.setItem(KEY, JSON.stringify({ hidden: this.hidden, glass: this.glass, tock: this.tock, downloads: this.downloads, earbuds: this.earbuds }));
    } catch {
      // Storage off: kept until Cue quits.
    }
    this.apply();
    State.notify();
  },
  apply() {
    if (typeof document !== "undefined") document.documentElement.style.setProperty("--island-alpha", String(1 - this.glass / 100));
    void Bridge.downloadsWatch(this.downloads);
  },
};
