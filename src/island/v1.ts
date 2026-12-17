// Cue 1.0's announcements: a download that finished, earbuds that connected,
// the class or meeting that is about to start. And copy-from-screen, which
// answers the same way.

import { Bridge, onEvent } from "../core/bridge";
import { State } from "../core/state";
import { Day, type Upcoming } from "../core/day";
import { Yours } from "../core/yours";
import { notice } from "./live";
import { N_, t } from "../i18n/i18n";

export interface LandedFile {
  id: number;
  name: string;
  size: number;
  openable: boolean;
}

/** Downloads finished since Cue started, newest first (the Files page lists them). */
export const Landed: LandedFile[] = [];

export async function copyFromScreen() {
  try {
    const text = await Bridge.ocrSnip();
    await Bridge.clipboardCopy(text);
    notice(t("Text copied. Paste it anywhere."));
  } catch (err) {
    const code = String(err);
    if (code.includes("cancelled") || code.includes("busy")) return;
    notice(code.includes("empty") ? t("No text in that box") : code.includes("no-ocr") ? t("Windows has no text reader for your language") : t("Couldn't read the screen"));
  }
}

/** How long before something starts Cue speaks up. */
const HEADS_UP_MS = 10 * 60_000;
const told = new Set<string>();

/** The one to announce now, if any: starting within ten minutes and not said yet. */
export function due(list: Upcoming[], now: number, said: Set<string>): Upcoming | null {
  // Reminders ring on their own.
  return list.find((x) => x.kind !== "reminder" && x.at > now && x.at - now <= HEADS_UP_MS && !said.has(`${x.title}@${x.at}`)) ?? null;
}

function headsUp() {
  const now = Date.now();
  const next = due(Day.upcoming(now), now, told);
  if (!next) return;
  told.add(`${next.title}@${next.at}`);
  const mins = Math.max(1, Math.round((next.at - now) / 60_000));
  const line = t("{title} in {n} min", { title: next.title, n: mins });
  const join = next.join;
  notice(join ? `${line} · ${t("Join")}` : next.where ? `${line} · ${next.where}` : line, {
    ms: 8000,
    onClick: join ? () => void Bridge.openUrl(join) : undefined,
  });
}

export function registerV1() {
  Yours.apply();
  void onEvent<LandedFile>("download-landed", (f) => {
    Landed.unshift(f);
    Landed.length = Math.min(Landed.length, 12);
    if (!Yours.downloads) return;
    notice(`${t("Downloaded")} · ${f.name}`, { ms: 7000, onClick: () => void Bridge.downloadOpen(f.id, !f.openable) });
    State.notify();
  });
  void onEvent<{ name: string; battery: number | null }>("audio-device", (d) => {
    if (!Yours.earbuds) return;
    notice(d.battery == null ? d.name : `${d.name} · ${d.battery}%`);
  });
  void Day.refresh(true);
  window.setInterval(() => {
    void Day.refresh();
    headsUp();
  }, 30_000);
}

export const V1_TEXTS = [N_("Downloaded"), N_("Join")];
