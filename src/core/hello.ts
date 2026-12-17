// The first request a new user ever sees: Tock asking to say hi. It teaches
// Y and N before Claude Code asks for anything real.
//
// It is deliberately nowhere near the permission flow: no State.pendingApproval,
// no request id, no Bridge call. Answering it can allow or deny nothing.

import { State } from "./state";

const KEY = "cue.hello-done";

function done(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) === "1";
  } catch {
    // Storage off: better never to ask than to ask on every launch.
    return true;
  }
}

export const Hello = {
  active: false,
  answer: null as "allow" | "deny" | null,
  startedAt: 0,
  /** How long his reply stays up before the card goes, ms. */
  replyMs: 2800,
  /** Set by main.ts: Tock reacts to the answer. */
  onReply: null as ((d: "allow" | "deny") => void) | null,

  shouldShow(): boolean {
    return !done() && !State.paused && !State.pendingApproval;
  },

  start(now = Date.now()) {
    this.active = true;
    this.answer = null;
    this.startedAt = now;
    State.notify();
  },

  reply(d: "allow" | "deny") {
    if (!this.active || this.answer) return;
    this.answer = d;
    this.onReply?.(d);
    try {
      globalThis.localStorage?.setItem(KEY, "1");
    } catch {
      // Nothing to remember it in.
    }
    State.notify();
    setTimeout(() => {
      this.active = false;
      this.answer = null;
      State.notify();
    }, this.replyMs);
  },
};

/** What the takeover card is showing, if anything. A real request always wins. */
export function takeover(): "approval" | "hello" | null {
  if (State.pendingApproval) return State.pendingApproval.questions ? null : "approval";
  return Hello.active ? "hello" : null;
}
