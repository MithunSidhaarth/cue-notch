// The Day tab: what is coming up, the timetable behind it, and Can I bunk?

import { h, clear } from "./dom";
import { Bridge } from "../core/bridge";
import { State } from "../core/state";
import { Day, sameDay } from "../core/day";
import { Bunk, percent, verdict } from "../core/bunk";
import { typingIn } from "./typing";
import { language, t, tl, tn } from "../i18n/i18n";
import type { ViewActions } from "./views";
import type { HomePage } from "./home-pages";

const clockOf = (ms: number) => new Date(ms).toLocaleTimeString(language() || undefined, { hour: "numeric", minute: "2-digit" });
/** Monday first, as a timetable is read. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
// 4 January 2026 is a Sunday: day n of that week names weekday n.
const dayName = (n: number) => new Date(2026, 0, 4 + n).toLocaleDateString(language() || undefined, { weekday: "short" });

export function buildDayPage(actions: ViewActions, openSettings: () => void): HomePage {
  // ── Next up ────────────────────────────────────────────────────────────────
  const list = h("div", { class: "hm-rows hm-up" });
  const calNote = h("button", { class: "hm-link", onclick: () => { actions.blip(); openSettings(); } });
  const name = h("input", { class: "hm-field", placeholder: tl("Class or lab"), maxlength: "60" });
  const room = h("input", { class: "hm-field short", placeholder: tl("Room"), maxlength: "30" });
  const at = h("input", { class: "hm-field short", type: "time" });
  const picked = new Set<number>();
  const chips = h("div", { class: "hm-chips" });
  function drawChips() {
    clear(chips);
    for (const d of WEEK) {
      chips.append(h("button", { class: picked.has(d) ? "hm-chip on" : "hm-chip", text: dayName(d), onclick: () => {
        if (!picked.delete(d)) picked.add(d);
        drawChips();
      } }));
    }
  }
  drawChips();
  const addClass = h("button", { class: "hm-btn acc", text: tl("Add class"), onclick: () => {
    if (!name.value.trim() || !at.value || !picked.size) {
      addErr.textContent = t("Give it a name, a time and at least one day.");
      return;
    }
    actions.blip();
    addErr.textContent = "";
    Day.add({ name: name.value.trim(), room: room.value.trim(), days: [...picked], at: at.value });
    name.value = room.value = at.value = "";
    picked.clear();
    drawChips();
    form.classList.remove("on");
    draw();
  } });
  const addErr = h("div", { class: "hm-err" });
  const form = h("div", { class: "hm-form" }, name, h("div", { class: "hm-row2" }, room, at), chips, h("div", { class: "hm-row2" }, addClass), addErr);
  const mine = h("div", { class: "hm-rows" });
  const addBtn = h("button", { class: "hm-btn", text: tl("Timetable"), onclick: () => { actions.blip(); form.classList.toggle("on"); draw(); } });
  const up = h(
    "section",
    { class: "hm-tile hm-nextup" },
    h("div", { class: "hm-th" }, h("span", { text: tl("Next up") }), h("span", { class: "hm-r" }, addBtn)),
    h("div", { class: "hm-tb" }, form, mine, list, calNote),
  );

  // ── Can I bunk? ────────────────────────────────────────────────────────────
  const rows = h("div", { class: "hm-rows hm-bunks" });
  const target = h("span", { class: "hm-num" });
  const step = (by: number) => {
    Bunk.target = Math.min(95, Math.max(50, Bunk.target + by));
    Bunk.save();
    draw();
  };
  const sName = h("input", { class: "hm-field", placeholder: tl("Subject"), maxlength: "40" });
  const sGot = h("input", { class: "hm-field num", type: "number", min: "0", placeholder: tl("Went") });
  const sOf = h("input", { class: "hm-field num", type: "number", min: "0", placeholder: tl("Of") });
  const addSubject = h("button", { class: "hm-btn acc", text: tl("Add"), onclick: () => {
    if (!sName.value.trim()) return;
    actions.blip();
    Bunk.add(sName.value, Number(sGot.value), Number(sOf.value));
    sName.value = sGot.value = sOf.value = "";
    draw();
  } });
  const bunk = h(
    "section",
    { class: "hm-tile hm-bunk" },
    h("div", { class: "hm-th" }, h("span", { text: tl("Can I bunk?") }), h("span", { class: "hm-r hm-step-pct" },
      h("button", { class: "hm-mini", text: "−", onclick: () => step(-5) }),
      target,
      h("button", { class: "hm-mini", text: "+", onclick: () => step(5) }),
    )),
    h("div", { class: "hm-tb" }, rows, h("div", { class: "hm-row2" }, sName, sGot, sOf, addSubject)),
  );

  function draw() {
    const now = Date.now();
    Day.memo.at = -Infinity;
    clear(list);
    const events = Day.upcoming(now).slice(0, 12);
    if (!events.length) list.append(h("div", { class: "hm-sub", text: t("Nothing today or tomorrow") }));
    let heading = "";
    for (const e of events) {
      const day = sameDay(e.at, now) ? t("Today") : t("Tomorrow");
      if (day !== heading) {
        heading = day;
        list.append(h("div", { class: "hm-up-day", text: day }));
      }
      const join = e.join;
      list.append(h(
        "div",
        { class: "hm-up-row" },
        h("span", { class: "hm-up-t", text: clockOf(e.at) }),
        h("div", {}, h("b", { class: "hm-ell", text: e.title }), e.where ? h("span", { class: "hm-sub hm-ell", text: e.where }) : ""),
        join ? h("button", { class: "hm-btn acc", text: t("Join"), onclick: () => void Bridge.openUrl(join) }) : "",
      ));
    }
    clear(mine);
    if (form.classList.contains("on")) {
      Day.classes.forEach((c, i) => {
        mine.append(h(
          "div",
          { class: "hm-up-row" },
          h("span", { class: "hm-up-t", text: c.at }),
          h("div", {}, h("b", { class: "hm-ell", text: c.name }), h("span", { class: "hm-sub hm-ell", text: [c.days.map(dayName).join(" "), c.room].filter(Boolean).join(" · ") })),
          h("button", { class: "hm-btn", text: t("Remove"), onclick: () => { Day.remove(i); draw(); } }),
        ));
      });
    }
    list.style.display = form.classList.contains("on") ? "none" : "";
    calNote.textContent = Day.calendar === "ok" ? t("Calendar connected") : Day.calendar === "error" ? t("Your calendar link isn't answering. Check it in Settings.") : t("Add your Google or Outlook calendar link in Settings");

    target.textContent = `${Bunk.target}%`;
    clear(rows);
    if (!Bunk.subjects.length) rows.append(h("div", { class: "hm-sub", text: t("Add a subject with how many classes you went to, out of how many.") }));
    Bunk.subjects.forEach((s, i) => {
      const v = verdict(s, Bunk.target);
      const say = v.kind === "none" ? t("No classes yet") : v.kind === "safe"
        ? (v.miss ? tn("You can miss {count} more", "You can miss {count} more", v.miss, { count: v.miss }) : t("Don't miss the next one"))
        : tn("Go to the next {count}", "Go to the next {count}", v.attend, { count: v.attend });
      rows.append(h(
        "div",
        { class: `hm-bunk-row ${v.kind}` },
        h("b", { class: "hm-pct", text: `${percent(s)}%` }),
        h("div", {}, h("b", { class: "hm-ell", text: s.name }), h("span", { class: "hm-sub", text: `${s.attended}/${s.held} · ${say}` })),
        h("button", { class: "hm-mini", title: t("I went"), text: "✓", onclick: () => { actions.blip(); Bunk.mark(i, true); draw(); } }),
        h("button", { class: "hm-mini", title: t("I missed it"), text: "✗", onclick: () => { actions.blip(); Bunk.mark(i, false); draw(); } }),
        h("button", { class: "hm-mini dim", title: t("Remove"), text: "⋯", onclick: (e: Event) => {
          // Two clicks: the first one asks.
          const b = e.currentTarget as HTMLElement;
          if (b.dataset.sure) { Bunk.remove(i); draw(); return; }
          b.dataset.sure = "1";
          b.textContent = "🗑";
          window.setTimeout(() => { delete b.dataset.sure; b.textContent = "⋯"; }, 2500);
        } }),
      ));
    });
  }

  const el = h("div", { class: "hm-pg hm-day-pg" }, up, bunk);
  typingIn(el);
  let calendar = Day.calendar;
  return {
    el,
    shown() {
      draw();
      void Day.refresh(true);
    },
    sync() {
      if (calendar === Day.calendar) return;
      calendar = Day.calendar;
      draw();
    },
    tick(now) {
      if (State.view === "home" && now - Day.memo.at > 60_000 && !el.contains(document.activeElement)) draw();
    },
  };
}
