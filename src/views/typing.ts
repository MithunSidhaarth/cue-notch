// The notch never takes the keyboard by itself. A field inside it borrows the
// keyboard while it is focused, and holds the notch open so it cannot fold
// away mid-word.

import { State } from "../core/state";
import { Bridge } from "../core/bridge";

let held = 0;
let pinnedBefore = false;

export function hold() {
  if (held++ === 0) {
    pinnedBefore = State.isPinned;
    State.isPinned = true;
    void Bridge.focusWindow(true);
    State.notify();
  }
}

export function release() {
  if (held === 0 || --held > 0) return;
  State.isPinned = pinnedBefore || !!State.pendingApproval;
  if (!State.homeTall) void Bridge.focusWindow(false);
  State.notify();
}

/** Every text field under `root` borrows the keyboard while it is being used. */
export function typingIn(root: HTMLElement) {
  let mine = false;
  const field = (t: EventTarget | null) => t instanceof HTMLElement && t.matches("input:not([type=checkbox]):not([type=range]), textarea");
  root.addEventListener("pointerdown", (e) => {
    if (!field(e.target) || mine) return;
    mine = true;
    hold();
    const input = e.target as HTMLElement;
    window.setTimeout(() => input.focus(), 30);
  });
  root.addEventListener("focusout", () => {
    // Moving between two fields of the same page is still typing.
    window.setTimeout(() => {
      if (!mine || (field(document.activeElement) && root.contains(document.activeElement))) return;
      mine = false;
      release();
    }, 120);
  });
}
