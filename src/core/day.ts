// "Next up": the next class, meeting or reminder, from three places — a
// timetable typed in here, the user's calendar link (iCal), and the to-do
// list's reminders.

import { Bridge } from "./bridge";
import { State } from "./state";
import { Todos } from "./extras";

export interface Klass {
  name: string;
  room: string;
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** "09:30" */
  at: string;
}

export interface Upcoming {
  title: string;
  where: string;
  at: number;
  /** A video call link found in the event. */
  join: string | null;
  kind: "class" | "event" | "reminder";
}

const JOIN = /https:\/\/(?:[\w-]+\.)*(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|webex\.com)\/[^\s"'<>\\,;]*/i;

export function joinLink(text: string): string | null {
  return text.match(JOIN)?.[0] ?? null;
}

/** When the timetable's classes fall in [from, until). Local time. */
export function classTimes(list: Klass[], from: number, until: number): Upcoming[] {
  const out: Upcoming[] = [];
  const start = new Date(from);
  for (let i = 0; ; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    if (day.getTime() >= until) break;
    for (const c of list) {
      if (!c.days.includes(day.getDay())) continue;
      const [hh, mm] = c.at.split(":").map(Number);
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm).getTime();
      if (at >= from && at < until) out.push({ title: c.name, where: c.room, at, join: null, kind: "class" });
    }
  }
  return out;
}

interface IcsTime {
  ms: number;
  utc: boolean;
  allDay: boolean;
}

// ponytail: TZID times are read as this PC's local time; right unless the calendar is kept in another zone.
function icsTime(value: string): IcsTime | null {
  const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? "0", m[5] ?? "0", m[6] ?? "0"].map(Number);
  const utc = m[7] === "Z";
  return { ms: utc ? Date.UTC(y, mo - 1, d, h, mi, s) : new Date(y, mo - 1, d, h, mi, s).getTime(), utc, allDay: !m[4] };
}

const unescape = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1");
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Start times of one event in [from, until), following DAILY and WEEKLY repeats. */
function occurrences(start: number, rule: string, skip: Set<number>, from: number, until: number): number[] {
  if (!rule) return start >= from && start < until && !skip.has(start) ? [start] : [];
  const parts = Object.fromEntries(rule.split(";").map((p) => p.split("=")));
  const freq = parts.FREQ;
  if (freq !== "DAILY" && freq !== "WEEKLY") return start >= from && start < until && !skip.has(start) ? [start] : [];
  const interval = Math.max(1, Number(parts.INTERVAL) || 1);
  const last = parts.UNTIL ? (icsTime(parts.UNTIL)?.ms ?? Infinity) : Infinity;
  const count = Number(parts.COUNT) || Infinity;
  const first = new Date(start);
  const byday = parts.BYDAY ? String(parts.BYDAY).split(",").map((x) => WEEKDAYS.indexOf(x.slice(-2))) : [first.getDay()];
  const out: number[] = [];
  let seen = 0;
  // Calendar days, not 24-hour steps, so a clock change does not move a class.
  for (let i = 0; i < 366 * 6; i++) {
    const at = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, first.getHours(), first.getMinutes(), first.getSeconds()).getTime();
    if (at >= until || at > last || seen >= count) break;
    if (freq === "DAILY") {
      if (i % interval) continue;
    } else {
      const week = Math.floor((i + first.getDay()) / 7);
      if (week % interval || !byday.includes(new Date(at).getDay())) continue;
    }
    seen++;
    if (at >= from && !skip.has(at)) out.push(at);
  }
  return out;
}

/** The timed events of an iCal file that start in [from, until). */
export function icsEvents(text: string, from: number, until: number): Upcoming[] {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const out: Upcoming[] = [];
  /** Single occurrences that were moved or cancelled: uid → original starts. */
  const moved = new Map<string, Set<number>>();
  const events: { uid: string; title: string; where: string; body: string; start: IcsTime; rule: string; skip: Set<number> }[] = [];
  let cur: Record<string, string> | null = null;
  let skip = new Set<number>();
  let depth = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = {};
      skip = new Set();
      depth = 0;
    } else if (cur && line.startsWith("BEGIN:")) depth++;
    else if (cur && line.startsWith("END:") && line !== "END:VEVENT") depth--;
    else if (line === "END:VEVENT" && cur) {
      const start = cur.DTSTART ? icsTime(cur.DTSTART) : null;
      const uid = cur.UID ?? "";
      const was = cur["RECURRENCE-ID"] ? icsTime(cur["RECURRENCE-ID"]) : null;
      if (was) {
        if (!moved.has(uid)) moved.set(uid, new Set());
        moved.get(uid)!.add(was.ms);
      }
      if (start && !start.allDay && cur.STATUS !== "CANCELLED") {
        events.push({ uid, title: unescape(cur.SUMMARY ?? ""), where: unescape(cur.LOCATION ?? ""), body: `${cur.URL ?? ""} ${cur.LOCATION ?? ""} ${unescape(cur.DESCRIPTION ?? "")} ${cur["X-GOOGLE-CONFERENCE"] ?? ""}`, start, rule: was ? "" : (cur.RRULE ?? ""), skip });
      }
      cur = null;
    } else if (cur && depth === 0) {
      const at = line.indexOf(":");
      if (at < 0) continue;
      const name = line.slice(0, at).split(";")[0];
      const value = line.slice(at + 1);
      if (name === "EXDATE") {
        for (const v of value.split(",")) {
          const t = icsTime(v);
          if (t) skip.add(t.ms);
        }
      } else cur[name] = value;
    }
  }
  for (const e of events) {
    const not = new Set([...e.skip, ...(e.rule ? (moved.get(e.uid) ?? []) : [])]);
    const join = joinLink(e.body);
    const where = joinLink(e.where) ? "" : e.where;
    for (const at of occurrences(e.start.ms, e.rule, not, from, until)) out.push({ title: e.title, where, at, join, kind: "event" });
  }
  return out.sort((a, b) => a.at - b.at);
}

const KEY = "cue.timetable";

function loadClasses(): Klass[] {
  try {
    const raw = JSON.parse(window.localStorage?.getItem(KEY) ?? "[]") as Klass[];
    return Array.isArray(raw) ? raw.filter((c) => c && typeof c.name === "string" && /^\d{2}:\d{2}$/.test(c.at) && Array.isArray(c.days)) : [];
  } catch {
    return [];
  }
}

/** Something that started this recently is still "now". */
export const STILL_NOW_MS = 10 * 60_000;

export const Day = {
  classes: loadClasses(),
  ics: null as string | null,
  /** null until asked; then whether a calendar link is saved and whether it answered. */
  calendar: null as "none" | "ok" | "error" | null,
  askedAt: -Infinity,
  memo: { at: -Infinity, list: [] as Upcoming[] },
  save() {
    try {
      window.localStorage?.setItem(KEY, JSON.stringify(this.classes));
    } catch {
      // Storage off: kept until Cue quits.
    }
    this.memo.at = -Infinity;
    State.notify();
  },
  add(c: Klass) {
    this.classes = [...this.classes, c];
    this.save();
  },
  remove(i: number) {
    this.classes = this.classes.filter((_, j) => j !== i);
    this.save();
  },
  /** Reads the calendar link again, at most every five minutes unless forced. */
  async refresh(force = false) {
    const now = Date.now();
    if (!force && now - this.askedAt < 5 * 60_000) return;
    this.askedAt = now;
    try {
      const text = await Bridge.calendarIcs();
      this.ics = text;
      this.calendar = text == null ? "none" : "ok";
    } catch {
      this.calendar = "error";
    }
    this.memo.at = -Infinity;
    State.notify();
  },
  /** Today and tomorrow, soonest first. */
  upcoming(now = Date.now()): Upcoming[] {
    if (now - this.memo.at < 20_000 && now >= this.memo.at) return this.memo.list;
    const d = new Date(now);
    const from = now - STILL_NOW_MS;
    const until = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2).getTime();
    const list = [
      ...classTimes(this.classes, from, until),
      ...(this.ics ? icsEvents(this.ics, from, until) : []),
      ...Todos.items
        .filter((x) => !x.done && x.due != null && x.due >= from && x.due < until)
        .map((x): Upcoming => ({ title: x.text, where: "", at: x.due!, join: null, kind: "reminder" })),
    ].sort((a, b) => a.at - b.at);
    this.memo = { at: now, list };
    return list;
  },
  next(now = Date.now()): Upcoming | null {
    return this.upcoming(now).find((x) => x.at >= now - STILL_NOW_MS) ?? null;
  },
};

export function sameDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

