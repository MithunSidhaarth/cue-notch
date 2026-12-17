import { test } from "node:test";
import assert from "node:assert/strict";
import { calc, clockTime, reminder, rows } from "../src/core/bar.ts";

const now = new Date(2026, 11, 17, 16, 0).getTime();
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const names = { copyText: "Copy text from screen", screenshot: "Screenshot", focus: "Focus", lock: "Lock the PC", fit: "Fit to upload", clip: "Lyric clip", bunk: "Can I bunk?", yours: "Make it yours", settings: "Settings" };
const ask = (q, more = {}) => rows(q, { now, clips: [], files: [], names, ...more });

test("sums", () => {
  assert.equal(calc("12 * (3 + 4)"), "84");
  assert.equal(calc("0.1+0.2"), "0.3");
  assert.equal(calc("1,200/4"), "300");
  assert.equal(calc("1/0"), null);
  assert.equal(calc("alert(1)"), null);
  assert.equal(calc("2026"), null);
  assert.equal(calc("2+"), null);
});

test("'at 6' in the afternoon is this evening", () => {
  assert.equal(clockTime("6", now, false), at(17, 18));
  assert.equal(clockTime("6am", now, false), at(18, 6));
  assert.equal(clockTime("9:15", now, true), at(18, 9, 15));
  assert.equal(clockTime("25", now, false), null);
});

test("reminders, both ways round", () => {
  assert.deepEqual(reminder("remind me in 20 min to call mom", now), { text: "call mom", due: now + 20 * 60_000 });
  assert.deepEqual(reminder("remind me to submit the lab record at 6pm", now), { text: "submit the lab record", due: at(17, 18) });
  assert.deepEqual(reminder("at 7:30 pm to leave", now), { text: "leave", due: at(17, 19, 30) });
  assert.deepEqual(reminder("remind me to pay fees tomorrow at 10", now), { text: "pay fees", due: at(18, 10) });
  assert.equal(reminder("meet at 6", now), null);
});

test("a reminder comes first and Ask stays available", () => {
  const r = ask("remind me in 5 min to stretch");
  assert.equal(r[0].kind, "reminder");
  assert.ok(r.some((x) => x.kind === "ask"));
});

test("a question goes to Cue first", () => {
  assert.equal(ask("what is entropy?")[0].kind, "ask");
});

test("actions are found by their words", () => {
  assert.equal(ask("ocr")[0].id, "copyText");
  assert.equal(ask("bunk")[0].id, "bunk");
  assert.equal(ask("compress")[0].id, "fit");
});

test("open goes to the app", () => {
  assert.deepEqual(ask("open spotify")[0], { kind: "app", name: "spotify" });
});

test("files and copied text are searched", () => {
  const r = ask("ticket", { clips: ["hall ticket number 1BM23"], files: ["Hall Ticket.pdf"] });
  assert.ok(r.some((x) => x.kind === "file" && x.name === "Hall Ticket.pdf"));
  assert.ok(r.some((x) => x.kind === "clip"));
});

test("nothing typed shows what it can do", () => {
  assert.ok(ask("").every((x) => x.kind === "action"));
});
