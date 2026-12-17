// The one bar, opened from the bottom of Home: type, and pick what was meant.

import { h, svg, clear } from "./dom";
import { State } from "../core/state";
import { Bridge } from "../core/bridge";
import { Todos } from "../core/extras";
import { rows, type ActionId, type Row } from "../core/bar";
import { copyFromScreen } from "../island/v1";
import { notice } from "../island/live";
import { startFocus } from "./extras";
import { Focus } from "../core/extras";
import { hold, release } from "./typing";
import { language, t, tl } from "../i18n/i18n";
import type { ViewActions } from "./views";

const SEARCH = "M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13zM15.5 15.5 20 20";

function names(): Record<ActionId, string> {
  return {
    copyText: t("Copy text from screen"),
    screenshot: t("Screenshot"),
    focus: t("Start a focus timer"),
    lock: t("Lock the PC"),
    fit: t("Fit a file to upload"),
    clip: t("Make a lyric clip"),
    bunk: t("Can I bunk?"),
    yours: t("Make it yours"),
    settings: t("Settings"),
  };
}

function label(row: Row, n: Record<ActionId, string>): [string, string] {
  switch (row.kind) {
    case "calc": return [`= ${row.value}`, t("Copy")];
    case "reminder": return [t("Remind me: {text}", { text: row.text }), new Date(row.due).toLocaleString(language() || undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })];
    case "action": return [n[row.id], ""];
    case "clip": return [row.text.replace(/\s+/g, " ").slice(0, 120), t("Copied before")];
    case "file": return [row.name, t("In your shelf")];
    case "app": return [t("Open {name}", { name: row.name }), t("App")];
    case "todo": return [t("Add to to-do: {text}", { text: row.text }), t("To-do")];
    case "ask": return [t("Ask Cue: {text}", { text: row.text }), ""];
  }
}

export interface BarView {
  el: HTMLElement;
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

export function buildBar(actions: ViewActions, go: (page: "fit" | "clip" | "day" | "yours" | "settings") => void): BarView {
  const input = h("input", { class: "hm-bar-in", placeholder: tl("Search, ask anything, or say what you need"), spellcheck: "false" });
  const list = h("div", { class: "hm-bar-list" });
  const el = h("div", { class: "hm-ask-view" }, h("div", { class: "hm-bar-row" }, svg(SEARCH, 18, { stroke: 2 }), input, h("kbd", { text: "Esc" })), list);
  let open = false;
  let found: Row[] = [];
  let at = 0;
  let clips: string[] = [];
  let files: string[] = [];

  function close() {
    if (!open) return;
    open = false;
    el.classList.remove("on");
    input.blur();
    release();
  }

  function run(row: Row) {
    actions.blip();
    close();
    switch (row.kind) {
      case "calc":
        void Bridge.clipboardCopy(row.value);
        notice(t("Copied {text}", { text: row.value }));
        return;
      case "reminder":
        Todos.add(row.text, row.due);
        notice(t("I'll remind you: {text}", { text: row.text }));
        return;
      case "clip":
        void Bridge.clipboardCopy(row.text);
        notice(t("Copied. Paste it anywhere."));
        return;
      case "file":
        void Bridge.shelfOpen(row.name);
        return;
      case "todo":
        Todos.add(row.text);
        return;
      case "app":
        Bridge.openApp(row.name).then(() => actions.collapse(), () => notice(t("I couldn't find an app called {name}", { name: row.name })));
        return;
      case "ask":
        State.chatDraft = row.text;
        State.chatAutoSend = true;
        actions.setView("prompt");
        return;
      case "action":
        switch (row.id) {
          case "copyText":
            actions.collapse();
            // The notch is out of the way before Windows freezes the screen.
            window.setTimeout(() => void copyFromScreen(), 350);
            return;
          case "screenshot":
            actions.collapse();
            void Bridge.screenSnip();
            return;
          case "focus":
            if (!Focus.active) startFocus(Focus.minutes);
            return;
          case "lock":
            void Bridge.lockScreen().catch(() => {});
            return;
          case "bunk": return go("day");
          case "fit": return go("fit");
          case "clip": return go("clip");
          case "yours": return go("yours");
          case "settings": return go("settings");
        }
    }
  }

  function render() {
    const n = names();
    found = rows(input.value, { now: Date.now(), clips, files, names: n });
    at = Math.min(at, Math.max(0, found.length - 1));
    clear(list);
    found.forEach((row, i) => {
      const [main, side] = label(row, n);
      list.append(h(
        "button",
        { class: i === at ? "hm-bar-hit on" : "hm-bar-hit", onclick: () => run(row) },
        h("span", { class: "hm-ell", text: main }),
        h("span", { class: "hm-bar-side", text: i === at ? (side ? `${side}  ↵` : "↵") : side }),
      ));
    });
    list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }

  input.addEventListener("input", () => {
    at = 0;
    render();
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      at = (at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % Math.max(1, found.length);
      render();
    } else if (e.key === "Enter" && found[at]) {
      e.preventDefault();
      run(found[at]);
    }
  });
  el.addEventListener("pointerdown", (e) => {
    if (e.target === el) close();
  });

  return {
    el,
    get isOpen() {
      return open;
    },
    close,
    open() {
      if (open) return;
      open = true;
      hold();
      el.classList.add("on");
      input.value = "";
      at = 0;
      render();
      void Bridge.clipboardHistory().then((c) => { clips = (c ?? []).map((x) => x.text); });
      void Bridge.shelfList().then((f) => { files = (f ?? []).map((x) => x.name); });
      window.setTimeout(() => input.focus(), 60);
    },
  };
}
