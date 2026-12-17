// "Can I bunk?": attendance per subject against a minimum percentage.

export interface Subject {
  name: string;
  attended: number;
  held: number;
}

export type Verdict =
  | { kind: "none" }
  /** At or over the line: this many can be missed and stay there. */
  | { kind: "safe"; miss: number }
  /** Under it: this many in a row, attended, to get back. */
  | { kind: "short"; attend: number };

/** `target` is a whole percentage, 1…99. Integer maths, so 75% of 4 is exactly 3. */
export function verdict(s: Subject, target: number): Verdict {
  if (s.held <= 0) return { kind: "none" };
  if (s.attended * 100 >= target * s.held) return { kind: "safe", miss: Math.floor((s.attended * 100) / target) - s.held };
  return { kind: "short", attend: Math.ceil((target * s.held - s.attended * 100) / (100 - target)) };
}

export function percent(s: Subject): number {
  return s.held <= 0 ? 0 : Math.floor((s.attended * 100) / s.held);
}

const KEY = "cue.bunk";

export const Bunk = {
  target: 75,
  subjects: [] as Subject[],
  load() {
    try {
      const raw = JSON.parse(window.localStorage?.getItem(KEY) ?? "null") as { target?: number; subjects?: Subject[] } | null;
      if (!raw) return;
      if (typeof raw.target === "number" && raw.target >= 1 && raw.target <= 99) this.target = Math.round(raw.target);
      if (Array.isArray(raw.subjects)) this.subjects = raw.subjects.filter((x) => x && typeof x.name === "string" && x.held >= x.attended && x.attended >= 0);
    } catch {
      // A broken entry starts over empty.
    }
  },
  save() {
    try {
      window.localStorage?.setItem(KEY, JSON.stringify({ target: this.target, subjects: this.subjects }));
    } catch {
      // Storage off: kept until Cue quits.
    }
  },
  add(name: string, attended: number, held: number) {
    const n = name.trim().slice(0, 40);
    if (!n) return;
    held = Math.max(0, Math.floor(held) || 0);
    attended = Math.min(held, Math.max(0, Math.floor(attended) || 0));
    this.subjects = [...this.subjects, { name: n, attended, held }];
    this.save();
  },
  mark(i: number, went: boolean) {
    this.subjects = this.subjects.map((s, j) => (j === i ? { ...s, held: s.held + 1, attended: s.attended + (went ? 1 : 0) } : s));
    this.save();
  },
  remove(i: number) {
    this.subjects = this.subjects.filter((_, j) => j !== i);
    this.save();
  },
};
Bunk.load();
