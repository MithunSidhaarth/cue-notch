// The one bar on Home: what a line of typing could mean. Pure — views/bar.ts
// draws the list and does what a row says.

import { minutesIn } from "./intents";

export type ActionId = "copyText" | "screenshot" | "focus" | "lock" | "fit" | "clip" | "bunk" | "yours" | "settings";

export type Row =
  | { kind: "calc"; value: string }
  | { kind: "reminder"; text: string; due: number }
  | { kind: "action"; id: ActionId }
  | { kind: "clip"; text: string }
  | { kind: "file"; name: string }
  | { kind: "app"; name: string }
  | { kind: "todo"; text: string }
  | { kind: "ask"; text: string };

/** English words that find each action; its translated name finds it too. */
const WORDS: Record<ActionId, string> = {
  copyText: "copy text from screen ocr grab read",
  screenshot: "screenshot snip capture",
  focus: "focus timer pomodoro",
  lock: "lock pc screen",
  fit: "fit to upload compress resize shrink kb pdf photo passport",
  clip: "lyric clip video song story",
  bunk: "can i bunk attendance classes",
  yours: "make it yours theme colour color transparency widgets customise customize",
  settings: "settings preferences options",
};

/** "6", "6:30", "6.30pm", "18:00" → the next time the clock says that. */
export function clockTime(text: string, now: number, tomorrow: boolean): number | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/i.exec(text.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const half = m[3]?.toLowerCase();
  if (min > 59 || h > 23 || (half && (h < 1 || h > 12))) return null;
  if (half) h = (h % 12) + (half === "pm" ? 12 : 0);
  const d = new Date(now);
  const at = (hour: number, plus: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus, hour, min).getTime();
  if (tomorrow) return at(h, 1);
  // "at 6" said in the afternoon means six this evening.
  const hours = !half && h >= 1 && h <= 12 ? [h % 12, (h % 12) + 12] : [h];
  const later = hours.map((x) => at(x, 0)).filter((x) => x > now).sort((a, b) => a - b);
  return later[0] ?? at(hours[0], 1);
}

const TIME = String.raw`(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)`;

export function reminder(raw: string, now: number): { text: string; due: number } | null {
  const s = raw.trim().replace(/\s+/g, " ");
  let m = /^(?:remind me )?in (.+?) (?:to |that |about )(.+)$/i.exec(s);
  if (m) {
    const mins = minutesIn(m[1].toLowerCase());
    if (mins) return { text: m[2], due: now + mins * 60_000 };
  }
  m = /^remind me (?:to |about )?(.+?) in (.+)$/i.exec(s);
  if (m) {
    const mins = minutesIn(m[2].toLowerCase());
    if (mins) return { text: m[1], due: now + mins * 60_000 };
  }
  m = new RegExp(`^(?:remind me )?(?:(tomorrow) )?at ${TIME} (?:to |about )(.+)$`, "i").exec(s);
  if (m) {
    const due = clockTime(m[2], now, !!m[1]);
    if (due != null) return { text: m[3], due };
  }
  m = new RegExp(`^(?:remind me (?:to |about )?)(.+?) (?:(tomorrow) )?at ${TIME}(?: (tomorrow))?$`, "i").exec(s);
  if (m) {
    const due = clockTime(m[3], now, !!(m[2] || m[4]));
    if (due != null) return { text: m[1], due };
  }
  return null;
}

/** + - * / % and brackets. Null for anything that is not a whole sum. */
export function calc(raw: string): string | null {
  const s = raw.replace(/[,\s]/g, "").replace(/[x×]/gi, "*").replace(/÷/g, "/");
  if (s.length > 120 || !/\d[-+*/%][-(\d.]|\)[-+*/%]|\d[-+*/%]\(/.test(s) || /[^-+*/%().\d]/.test(s)) return null;
  let i = 0;
  const sum = (): number => {
    let v = product();
    while (s[i] === "+" || s[i] === "-") v = s[i++] === "+" ? v + product() : v - product();
    return v;
  };
  const product = (): number => {
    let v = atom();
    while (s[i] === "*" || s[i] === "/" || s[i] === "%") {
      const op = s[i++];
      const b = atom();
      v = op === "*" ? v * b : op === "/" ? v / b : v % b;
    }
    return v;
  };
  const atom = (): number => {
    if (s[i] === "-") { i++; return -atom(); }
    if (s[i] === "(") {
      i++;
      const v = sum();
      if (s[i++] !== ")") return NaN;
      return v;
    }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) return NaN;
    i += m[0].length;
    return Number(m[0]);
  };
  const v = sum();
  if (i !== s.length || !Number.isFinite(v)) return null;
  return String(Number(v.toPrecision(12)));
}

export function rows(
  raw: string,
  ctx: { now: number; clips: string[]; files: string[]; names: Record<ActionId, string> },
): Row[] {
  const q = raw.trim();
  if (!q) return (Object.keys(WORDS) as ActionId[]).slice(0, 6).map((id) => ({ kind: "action", id }));
  const out: Row[] = [];
  const low = q.toLowerCase();

  const value = calc(q);
  if (value != null) out.push({ kind: "calc", value });
  const rem = reminder(q, ctx.now);
  if (rem) out.push({ kind: "reminder", ...rem });

  const words = low.split(/\s+/);
  if (low.length >= 2) {
    for (const id of Object.keys(WORDS) as ActionId[]) {
      const hay = `${WORDS[id]} ${ctx.names[id].toLowerCase()}`;
      if (words.every((w) => hay.startsWith(w) || hay.includes(` ${w}`))) out.push({ kind: "action", id });
    }
    for (const name of ctx.files.filter((f) => f.toLowerCase().includes(low)).slice(0, 3)) out.push({ kind: "file", name });
    for (const text of ctx.clips.filter((c) => c.toLowerCase().includes(low)).slice(0, 3)) out.push({ kind: "clip", text });
  }

  const open = /^(?:open|launch) (.+)$/i.exec(q);
  if (open) out.unshift({ kind: "app", name: open[1] });
  else if (!rem && value == null && words.length <= 3 && q.length <= 30 && !/[?]/.test(q)) out.push({ kind: "app", name: q });

  const ask: Row = { kind: "ask", text: q };
  const question = /\?$|^(what|why|how|who|when|where|which|can you|could you|explain|write|tell)\b/i.test(q);
  if (question && !rem) out.unshift(ask);
  else out.push(ask);
  if (!rem && value == null) out.push({ kind: "todo", text: q });
  return out;
}
