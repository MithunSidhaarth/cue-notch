// Where the notch sits along the top of the screen. Dragging it moves the
// window as far as the window can go, and the island the rest of the way
// inside the window, so the closed notch reaches the corners and the open one
// still fits on the screen.

import { Bridge } from "../core/bridge";
import { PANEL_W } from "../core/layout";

const KEY = "cue.notch-x";
/** Pointer travel before a press counts as a drag, px. */
const SLOP = 5;
/** Let go this close to the middle and it snaps back to the middle, px. */
const SNAP = 18;

const clamp = (v: number, room: number) => Math.max(-room, Math.min(room, v));

/** The island's shift inside its window, for a notch `w` wide wanted `want` px off centre. */
export function shiftFor(want: number, windowOffset: number, w: number, panel: number): number {
  return Math.round(clamp(want - windowOffset, Math.max(0, (panel - w) / 2)));
}

/** Where a drag puts a notch `w` wide on a display `screen` wide. */
export function dragTo(start: number, dx: number, w: number, screen: number): number {
  const at = clamp(start + dx, Math.max(0, (screen - w) / 2));
  return Math.abs(at) < SNAP ? 0 : Math.round(at);
}

export class NotchPlace {
  /** How far from the middle of the screen the user wants the notch, px. */
  private want = 0;
  /** How far the window itself has moved. */
  private win = 0;
  private screen = typeof window === "undefined" ? 1920 : window.screen.width;
  /** Width of the overlay window the island sits in, updated by the island as the
   *  window is resized per view; starts at the full panel. Bounds how far the
   *  island can shift inside the window before it would clip. */
  windowWidth = PANEL_W;
  private busy = false;
  private next: number | null = null;
  downX = 0;
  downY = 0;
  private changed: () => void;

  constructor(changed: () => void) {
    this.changed = changed;
    try {
      const saved = Number(localStorage.getItem(KEY));
      if (Number.isFinite(saved)) this.want = saved;
    } catch {
      // No storage: the notch starts in the middle.
    }
  }

  shift(w: number): number {
    return shiftFor(this.want, this.win, w, this.windowWidth);
  }

  private moveWindow(to: number) {
    if (this.busy) {
      this.next = to;
      return;
    }
    this.busy = true;
    void Promise.resolve(Bridge.setNotchOffset(to))
      .then((res) => {
        if (res && res[1] > 0) {
          [this.win, this.screen] = res;
          this.changed();
        }
      })
      .catch(() => {})
      .finally(() => {
        this.busy = false;
        const next = this.next;
        this.next = null;
        if (next != null && next !== this.win) this.moveWindow(next);
      });
  }

  attach(el: HTMLElement, o: { width(): number; canStart(e: PointerEvent): boolean; click(): void }) {
    if (this.want !== 0) this.moveWindow(this.want);
    let press: { id: number; x: number; from: number; moved: boolean; handle: boolean } | null = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.downX = e.clientX;
      this.downY = e.clientY;
      const w = o.width();
      press = { id: e.pointerId, x: e.screenX, from: this.win + this.shift(w), moved: false, handle: o.canStart(e) };
      // Held from the first pixel: a quick flick leaves a small notch before
      // the slop is used up. Controls keep their own clicks.
      if (press.handle) el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!press || e.pointerId !== press.id || !press.handle) return;
      const dx = e.screenX - press.x;
      if (!press.moved && Math.abs(dx) < SLOP) return;
      press.moved = true;
      el.style.cursor = "grabbing";
      this.want = dragTo(press.from, dx, o.width(), this.screen);
      this.moveWindow(this.want);
      this.changed();
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!press || e.pointerId !== press.id) return;
      const { moved, handle } = press;
      press = null;
      el.style.cursor = "";
      if (moved) {
        try {
          localStorage.setItem(KEY, String(this.want));
        } catch {
          // It still moved; it just won't be remembered.
        }
      } else if (handle && !cancelled) o.click();
    };
    el.addEventListener("pointerup", (e) => end(e, false));
    el.addEventListener("pointercancel", (e) => end(e, true));
  }
}
