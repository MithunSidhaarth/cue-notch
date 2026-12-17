// What the agents are doing right now, in words and in Tock's face: the closed
// notch's status line, his moods, the plan's pace. Pure apart from the small
// `Work` store at the bottom, so it is tested without a notch (tests/work.test.mjs).

import { N_, t } from "../i18n/i18n";
import type { PlanWindow } from "./plan";

export type Activity = "tests" | "command" | "edit" | "read" | "search" | "web" | "other";

const TESTS = /\b(npm (run )?test|pnpm (run )?test|yarn test|bun test|cargo test|pytest|go test|vitest|jest|dotnet test|mvn test|gradle test|node --test)\b/i;

/** Commands that deserve a second look before Allow. Not a security check: it only moves Tock's eyes and words a warning. */
const RISKY = [
  /\brm\s+(-\S+\s+)*-(?=\S*[rR])\S+/,
  /\brm\s+.*--recursive\b/,
  /\bRemove-Item\b.*-Recurse\b/i,
  /\b(rmdir|rd)\s+\/s\b/i,
  /\bdel\s+\/[sq]\b/i,
  /\bgit\s+push\b.*(--force\b|--force-with-lease\b|\s-f\b)/,
  /\bgit\s+reset\s+--hard\b/,
  /\bgit\s+clean\s+-\S*f/,
  /\bdrop\s+(table|database)\b/i,
  /\bformat\s+[a-z]:/i,
];

export function isRisky(command: string): boolean {
  return RISKY.some((r) => r.test(command));
}

export function classify(tool: string, input: Record<string, unknown>): Activity {
  const command = typeof input.command === "string" ? input.command : "";
  if (command) return TESTS.test(command) ? "tests" : "command";
  switch (tool) {
    case "Edit": case "MultiEdit": case "Write": case "NotebookEdit": case "write_to_file": case "replace_file_content":
      return "edit";
    case "Read": case "LS": case "view_file":
      return "read";
    case "Glob": case "Grep":
      return "search";
    case "WebSearch": case "WebFetch": case "search_web": case "read_url_content":
      return "web";
    default:
      return "other";
  }
}

const DOING: Record<Activity, string> = {
  tests: N_("{name} is running tests"),
  command: N_("{name} is running a command"),
  edit: N_("{name} is editing files"),
  read: N_("{name} is reading code"),
  search: N_("{name} is searching the code"),
  web: N_("{name} is looking things up"),
  other: N_("{name} is working"),
};

/** "40s", "6m", "1h 12m": short enough for the closed notch. */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** The closed notch's line for one session, or null when it has nothing to say. */
export function statusLine(
  task: { name: string; state: string },
  activity: Activity | null,
  startedAt: number | null,
  now: number,
): string | null {
  const name = task.name;
  let text: string;
  switch (task.state) {
    case "approval": return t("{name} needs your OK", { name });
    case "question": return t("{name} has a question", { name });
    case "ratelimit": return t("{name} hit the rate limit", { name });
    case "error": return t("{name} hit an error", { name });
    case "thinking": text = t("{name} is thinking", { name }); break;
    case "working": case "searching": text = t(DOING[activity ?? "other"], { name }); break;
    default: return null;
  }
  return startedAt == null ? text : `${text}, ${elapsed(now - startedAt)}`;
}

// ── The plan's pace ──────────────────────────────────────────────────────────

export const FIVE_HOURS_MS = 5 * 3_600_000;

export type Pace =
  | { kind: "empty"; resetsAt: number }
  | { kind: "runsOut"; at: number }
  | { kind: "lasts"; resetsAt: number }
  | { kind: "early"; resetsAt: number };

/** Where the 5-hour window is heading if the rest of it is used like the start of it. */
export function pace(w: PlanWindow, now: number): Pace {
  if (w.usedPct >= 100) return { kind: "empty", resetsAt: w.resetsAt };
  const spent = now - (w.resetsAt - FIVE_HOURS_MS);
  // A few minutes of use says nothing about the next five hours.
  if (spent < 15 * 60_000 || w.usedPct < 5) return { kind: "early", resetsAt: w.resetsAt };
  const at = now + ((100 - w.usedPct) * spent) / w.usedPct;
  return at < w.resetsAt ? { kind: "runsOut", at } : { kind: "lasts", resetsAt: w.resetsAt };
}

// ── Tock's mood ──────────────────────────────────────────────────────────────

export type Mood = "nervous" | "sideeye" | "asleep" | null;

export function moodFor(o: {
  now: number;
  plan: PlanWindow | undefined;
  pendingCommand: string | null;
  riskyUntil: number;
  running: { state: string; activity: Activity | null }[];
}): Mood {
  if (o.pendingCommand != null && isRisky(o.pendingCommand)) return "sideeye";
  if (o.riskyUntil > o.now) return "sideeye";
  if (o.running.some((r) => r.state === "working" && r.activity === "tests")) return "nervous";
  if (o.plan && o.plan.usedPct >= 100 && o.plan.resetsAt > o.now) return "asleep";
  return null;
}

/** How long Tock keeps looking sideways after a risky command went by. */
export const SIDE_EYE_MS = 6000;

/** What each session is doing, by pill id. Written by island/hooks.ts. */
export const Work = {
  activity: new Map<string, Activity>(),
  riskyUntil: 0,
  note(id: string, tool: string, input: Record<string, unknown>, now = Date.now()): Activity {
    const a = classify(tool, input);
    this.activity.set(id, a);
    if (typeof input.command === "string" && isRisky(input.command)) this.riskyUntil = now + SIDE_EYE_MS;
    return a;
  },
  clear(id: string) {
    this.activity.delete(id);
  },
};
