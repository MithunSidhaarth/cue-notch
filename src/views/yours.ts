// Make it yours: widgets, glass, Tock's colour, announcements.

import { h, clear } from "./dom";
import { State } from "../core/state";
import { PRESETS, TOCK_COLORS, WIDGETS, Yours, type Preset, type Widget } from "../core/yours";
import { t, tl } from "../i18n/i18n";
import type { ViewActions } from "./views";
import type { HomePage } from "./home-pages";

function widgetName(w: Widget): string {
  switch (w) {
    case "media": return t("Music");
    case "today": return t("Clock and next up");
    case "todo": return t("To-do");
    case "focus": return t("Focus");
    case "agents": return t("Agents");
    case "system": return t("System");
  }
}

function presetName(p: Preset): string {
  return p === "college" ? t("College") : p === "work" ? t("Work") : t("Coding");
}

export function buildYoursPage(actions: ViewActions): HomePage {
  const widgets = h("div", { class: "hm-rows" });
  const presets = h("div", { class: "hm-chips" });
  const left = h(
    "section",
    { class: "hm-tile" },
    h("div", { class: "hm-th" }, h("span", { text: tl("On your Home") })),
    h("div", { class: "hm-tb" }, widgets, h("div", { class: "hm-lab", text: tl("I use Cue for") }), presets),
  );

  const glass = h("input", { class: "hm-range", type: "range", min: "0", max: "60" });
  const glassNum = h("span", { class: "hm-num" });
  glass.addEventListener("input", () => Yours.set({ glass: Number(glass.value) }));
  const colors = h("div", { class: "hm-swatches" });
  const notices = h("div", { class: "hm-rows" });
  const right = h(
    "section",
    { class: "hm-tile" },
    h("div", { class: "hm-th" }, h("span", { text: tl("Look") })),
    h(
      "div",
      { class: "hm-tb" },
      h("div", { class: "hm-lab" }, h("span", { text: tl("Transparency") }), glassNum),
      glass,
      h("div", { class: "hm-lab", text: tl("Tock's colour") }),
      colors,
      h("div", { class: "hm-lab", text: tl("Tell me when") }),
      notices,
    ),
  );

  const toggle = (label: string, on: boolean, flip: () => void) => {
    const box = h("input", { type: "checkbox" });
    box.checked = on;
    box.addEventListener("change", () => {
      actions.blip();
      flip();
      draw();
    });
    return h("label", { class: "hm-tog" }, h("span", { text: label }), box);
  };

  function draw() {
    clear(widgets);
    for (const w of WIDGETS) {
      widgets.append(toggle(widgetName(w), Yours.shows(w), () => Yours.set({ hidden: Yours.shows(w) ? [...Yours.hidden, w] : Yours.hidden.filter((x) => x !== w) })));
    }
    clear(presets);
    const same = (a: readonly Widget[]) => a.length === Yours.hidden.length && a.every((x) => Yours.hidden.includes(x));
    for (const p of Object.keys(PRESETS) as Preset[]) {
      presets.append(h("button", { class: same(PRESETS[p]) ? "hm-chip on" : "hm-chip", text: presetName(p), onclick: () => {
        actions.blip();
        Yours.set({ hidden: [...PRESETS[p]] });
        draw();
      } }));
    }
    glass.value = String(Yours.glass);
    drawGlass();
    clear(colors);
    for (const c of TOCK_COLORS) {
      const b = h("button", { class: c === Yours.tock.toUpperCase() ? "hm-swatch on" : "hm-swatch", title: c, onclick: () => {
        actions.blip();
        Yours.set({ tock: c });
        draw();
      } });
      b.style.background = c;
      colors.append(b);
    }
    clear(notices);
    notices.append(
      toggle(t("A download finishes"), Yours.downloads, () => Yours.set({ downloads: !Yours.downloads })),
      toggle(t("Earbuds or a speaker connect"), Yours.earbuds, () => Yours.set({ earbuds: !Yours.earbuds })),
    );
  }
  function drawGlass() {
    glassNum.textContent = `${Yours.glass}%`;
    glass.style.setProperty("--v", `${(Yours.glass / 60) * 100}%`);
  }

  return {
    el: h("div", { class: "hm-pg hm-yours-pg" }, left, right),
    shown: draw,
    sync() {
      if (State.view === "home") drawGlass();
    },
  };
}
