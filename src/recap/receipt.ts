// Today's receipt: what the agents did since midnight, as one line on Home and
// as a square image to paste anywhere. Numbers come from the same history as
// the weekly recap (counts only, never a prompt, command or path).

import { TockEngine } from "../avatar/tock";
import { dayMonth, t, tn } from "../i18n/i18n";
import { addDays, formatDuration, mergedSeconds, type RecapHistory } from "./summary";

export interface DaySummary {
  date: Date;
  minutes: number;
  sessions: number;
  approvals: number;
  denied: number;
  files: number;
  commands: number;
  linesAdded: number;
  linesRemoved: number;
}

/** The local day holding `now`, or null when no session finished in it. */
export function summarizeDay(history: RecapHistory, now: Date): DaySummary | null {
  const date = addDays(now, 0);
  const from = date.getTime() / 1000;
  const to = addDays(now, 1).getTime() / 1000;
  const turns = history.turns.filter((x) => x.start >= from && x.start < to);
  if (!turns.length) return null;
  const decisions = history.decisions.filter((d) => d.date >= from && d.date < to);
  const sum = (f: (x: (typeof turns)[number]) => number) => turns.reduce((n, x) => n + f(x), 0);
  return {
    date,
    minutes: Math.floor(mergedSeconds(turns) / 60),
    sessions: turns.length,
    approvals: decisions.filter((d) => d.decision === "allow" || d.decision === "always").length,
    denied: decisions.filter((d) => d.decision === "deny").length,
    files: sum((x) => x.filesChanged),
    commands: sum((x) => x.commandsRun),
    linesAdded: sum((x) => x.linesAdded),
    linesRemoved: sum((x) => x.linesRemoved),
  };
}

export function verdict(minutes: number): string {
  if (minutes < 30) return t("Tock barely woke up.");
  if (minutes < 120) return t("Tock is warmed up.");
  if (minutes < 360) return t("Tock is tired.");
  return t("Tock wants overtime pay.");
}

export function receiptLine(d: DaySummary): string {
  return [
    t("{time} of agents", { time: formatDuration(d.minutes) }),
    tn("{count} approval", "{count} approvals", d.approvals, { count: d.approvals }),
    tn("{count} file changed", "{count} files changed", d.files, { count: d.files }),
  ].join(" · ");
}

/** The receipt as a 1080 × 1080 image, drawn once. */
export function drawReceipt(d: DaySummary): HTMLCanvasElement {
  const S = 1080;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const x = c.getContext("2d")!;
  const font = `system-ui, "Segoe UI Variable Display", "Segoe UI", sans-serif`;
  const mono = `"Cascadia Mono", "Consolas", ui-monospace, monospace`;

  x.fillStyle = "#0b0b0c";
  x.fillRect(0, 0, S, S);
  const glow = x.createRadialGradient(S / 2, 150, 20, S / 2, 150, 620);
  glow.addColorStop(0, "rgba(255,176,0,0.22)");
  glow.addColorStop(1, "rgba(255,176,0,0)");
  x.fillStyle = glow;
  x.fillRect(0, 0, S, S);

  const tock = new TockEngine();
  tock.mood = d.minutes >= 120 ? "asleep" : null;
  tock.update(0.016);
  x.save();
  x.translate(S / 2 - 140, 20);
  tock.draw(x, 280, 280);
  x.restore();

  x.textAlign = "center";
  x.textBaseline = "alphabetic";
  x.fillStyle = "#85847f";
  x.font = `600 34px ${font}`;
  x.fillText(dayMonth(d.date.getMonth(), d.date.getDate()), S / 2, 345);
  x.fillStyle = "#f3f1ec";
  x.font = `700 190px ${font}`;
  x.fillText(formatDuration(d.minutes), S / 2, 540);
  x.fillStyle = "#bdbbb5";
  x.font = `500 40px ${font}`;
  x.fillText(t("of agents working for me"), S / 2, 604);

  const rows: [string, string][] = [
    [t("sessions"), String(d.sessions)],
    [t("approvals"), String(d.approvals)],
    [t("files changed"), String(d.files)],
    [t("lines"), `+${d.linesAdded} −${d.linesRemoved}`],
  ];
  let y = 710;
  x.font = `500 36px ${mono}`;
  for (const [label, value] of rows) {
    x.textAlign = "left";
    x.fillStyle = "#85847f";
    x.fillText(label, 210, y);
    x.textAlign = "right";
    x.fillStyle = "#f3f1ec";
    x.fillText(value, S - 210, y);
    y += 56;
  }

  x.textAlign = "center";
  x.fillStyle = "#ffb000";
  x.font = `600 44px ${font}`;
  x.fillText(verdict(d.minutes), S / 2, 975);
  x.fillStyle = "#55554f";
  x.font = `500 28px ${font}`;
  x.fillText("Cue · cue.mithunsidhaarth.in", S / 2, 1035);
  return c;
}
