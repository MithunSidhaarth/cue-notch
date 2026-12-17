// A permission request takes the whole notch: who is asking, the exact thing
// being authorised, and the two answers. Tock's first-run "can I say hi?"
// (core/hello.ts) is shown on the same card, on its own code path.

import { h, visibleText } from "./dom";
import { State } from "../core/state";
import { Hello, takeover } from "../core/hello";
import { elapsed, isRisky, classify } from "../core/work";
import { t, tl } from "../i18n/i18n";
import type { ViewActions } from "./views";

/** Same guard as the old card: the card appears under a hand that was busy elsewhere. */
export const TAKE_GUARD_MS = 600;

function ask(tool: string, target: string): string {
  switch (tool) {
    case "Bash": case "PowerShell": case "run_command":
      return classify(tool, { command: target }) === "tests" ? t("wants to run your tests") : t("wants to run a command");
    case "Write": case "Edit": case "MultiEdit": case "NotebookEdit": case "write_to_file": case "replace_file_content":
      return t("wants to change a file");
    case "Read": case "LS": case "view_file":
      return t("wants to read a file");
    case "WebFetch": case "read_url_content":
      return t("wants to open a web page");
    case "WebSearch": case "search_web":
      return t("wants to search the web");
    default:
      return t("wants to use {tool}", { tool });
  }
}

export function buildTakeover(
  actions: ViewActions,
): { el: HTMLElement; sync(): void } {
  const who = h("b", { class: "hm-ell" });
  const waited = h("span", { class: "hm-take-wait" });
  const title = h("div", { class: "hm-take-title" });
  const what = h("div", { class: "hm-take-cmd" });
  const note = h("div", { class: "hm-take-note" });
  const warn = h("div", { class: "hm-take-warn", text: tl("This can delete or overwrite things. Read it first.") });

  let shownFor: string | null = null;
  let shownAt = 0;
  let since = 0;

  const answer = (d: "allow" | "deny") => {
    if (performance.now() - shownAt < TAKE_GUARD_MS) return;
    const kind = takeover();
    if (kind === "approval") {
      // Only the request that was on screen for the whole guard can be answered.
      if (State.pendingApproval!.requestId !== shownFor) return;
      actions.decide(d);
    } else if (kind === "hello" && !Hello.answer) {
      Hello.reply(d);
    }
  };

  const allow = h("button", { class: "hm-btn acc", onclick: () => answer("allow") }, h("span", { text: tl("Allow") }), h("kbd", { text: "Y" }));
  const deny = h("button", { class: "hm-btn", onclick: () => answer("deny") }, h("span", { text: tl("Deny") }), h("kbd", { text: "N" }));
  const terminal = h("button", { class: "hm-btn", text: tl("Answer in terminal"), onclick: () => {
    if (takeover() !== "approval") return;
    actions.openTerminal();
    actions.answerInTerminal();
  } });
  const later = h("button", { class: "hm-btn hm-take-later", text: tl("Later"), onclick: () => actions.foldApproval() });
  const buttons = h("div", { class: "hm-take-keys" }, allow, deny, terminal, h("span", { class: "hm-sp" }), later);

  const el = h(
    "div",
    { class: "hm-take" },
    h("div", { class: "hm-take-head" }, who, waited),
    title,
    what,
    note,
    warn,
    buttons,
  );

  window.addEventListener("keydown", (e) => {
    if (State.view !== "home" || State.mode !== "expanded" || !takeover()) return;
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    // A "y" being typed into a field is a letter, not an answer.
    if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
    const key = e.key.toLowerCase();
    if (key === "y") answer("allow");
    else if (key === "n") answer("deny");
  });

  const tick = () => {
    const text = takeover() === "approval" ? t("waiting {time}", { time: elapsed(Date.now() - since) }) : "";
    if (waited.textContent !== text) waited.textContent = text;
  };
  window.setInterval(() => {
    if (shownFor && State.mode === "expanded") tick();
  }, 1000);

  return {
    el,
    sync() {
      const kind = takeover();
      const id = kind === "approval" ? State.pendingApproval!.requestId : kind === "hello" ? "hello" : null;
      if (id !== shownFor) {
        shownFor = id;
        shownAt = performance.now();
        since = Date.now();
      }
      if (!kind) return;
      const real = kind === "approval";
      terminal.style.display = real ? "" : "none";
      later.style.display = real ? "" : "none";
      buttons.style.visibility = !real && Hello.answer ? "hidden" : "";
      if (real) {
        const req = State.pendingApproval!;
        const task = State.tasks.find((x) => x.id === req.pillId);
        const folder = task?.sessionCwd?.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
        who.textContent = [task?.name ?? "Claude", folder !== task?.name ? folder : ""].filter(Boolean).join(" · ");
        const prefix = `${req.tool} · `;
        const target = req.command.startsWith(prefix) ? req.command.slice(prefix.length) : req.command;
        title.textContent = ask(req.tool, target);
        what.textContent = visibleText(target || req.tool);
        note.textContent = req.note ? `“${req.note}”` : "";
        warn.style.display = isRisky(target) ? "" : "none";
      } else {
        who.textContent = "Tock";
        warn.style.display = "none";
        if (Hello.answer === "allow") {
          title.textContent = t("That's the whole job.");
          what.textContent = t("Hi! Next time it'll be Claude asking, and you press the same Y.");
          note.textContent = "";
        } else if (Hello.answer === "deny") {
          title.textContent = t("Rude. I'll live.");
          what.textContent = t("That's also how you tell Claude no. Press N and it doesn't run.");
          note.textContent = "";
        } else {
          title.textContent = t("wants to say hi");
          what.textContent = t("Can I say hi?");
          note.textContent = t("This one is practice. Press Y or N, nothing will run.");
        }
      }
      note.style.display = note.textContent ? "" : "none";
      tick();
    },
  };
}
