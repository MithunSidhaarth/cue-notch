// What the agents are doing, in words and in Tock's face; the plan's pace; the
// day's receipt; and that the first-run hello can never answer a real request.

import { beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { calls } from "./tauri.mjs";
import { classify, isRisky, moodFor, pace, statusLine, FIVE_HOURS_MS } from "../src/core/work.ts";
import { Hello, takeover } from "../src/core/hello.ts";
import { State } from "../src/core/state.ts";
import { summarizeDay } from "../src/recap/receipt.ts";
import { DEFAULT_PREFS } from "../src/recap/summary.ts";

test("a tool call is sorted into what the notch will say about it", () => {
  assert.equal(classify("Bash", { command: "npm test" }), "tests");
  assert.equal(classify("Bash", { command: "cargo test --workspace" }), "tests");
  assert.equal(classify("Bash", { command: "git status" }), "command");
  assert.equal(classify("Edit", { file_path: "a.ts" }), "edit");
  assert.equal(classify("Read", {}), "read");
  assert.equal(classify("Grep", {}), "search");
  assert.equal(classify("WebSearch", {}), "web");
  assert.equal(classify("TodoWrite", {}), "other");
});

test("commands that deserve a second look", () => {
  for (const c of ["rm -rf build", "rm -fr /tmp/x", "rm -v -r dist", "Remove-Item dist -Recurse -Force", "rmdir /s /q out", "git push --force", "git reset --hard HEAD~3", "git clean -fd", "DROP TABLE users"]) {
    assert.ok(isRisky(c), c);
  }
  for (const c of ["rm notes.txt", "npm test", "git push origin main", "git status", "ls -r", "echo format"]) {
    assert.ok(!isRisky(c), c);
  }
});

test("the closed notch's line", () => {
  const claude = (state) => ({ name: "Claude Code", state });
  assert.equal(statusLine(claude("working"), "tests", 1000, 361_000), "Claude Code is running tests, 6m");
  assert.equal(statusLine(claude("working"), "edit", null, 0), "Claude Code is editing files");
  assert.equal(statusLine(claude("working"), null, 0, 42_000), "Claude Code is working, 42s");
  assert.equal(statusLine(claude("approval"), "command", 0, 42_000), "Claude Code needs your OK");
  assert.equal(statusLine(claude("idle"), null, 0, 42_000), null);
  assert.equal(statusLine(claude("finished"), null, 0, 42_000), null);
});

test("the plan's pace", () => {
  const now = 100 * FIVE_HOURS_MS;
  const hour = 3_600_000;
  // Two hours in, 80 % used: the last 20 % goes in half an hour.
  assert.deepEqual(pace({ usedPct: 80, resetsAt: now + 3 * hour }, now), { kind: "runsOut", at: now + hour / 2 });
  // Four hours in, 40 % used: it outlasts the window.
  assert.equal(pace({ usedPct: 40, resetsAt: now + hour }, now).kind, "lasts");
  assert.equal(pace({ usedPct: 100, resetsAt: now + hour }, now).kind, "empty");
  // Too early to say.
  assert.equal(pace({ usedPct: 9, resetsAt: now + FIVE_HOURS_MS - 60_000 }, now).kind, "early");
  assert.equal(pace({ usedPct: 2, resetsAt: now + hour }, now).kind, "early");
});

test("Tock's mood", () => {
  const base = { now: 1000, plan: undefined, pendingCommand: null, riskyUntil: 0, running: [] };
  assert.equal(moodFor(base), null);
  assert.equal(moodFor({ ...base, running: [{ state: "working", activity: "tests" }] }), "nervous");
  assert.equal(moodFor({ ...base, running: [{ state: "working", activity: "edit" }] }), null);
  assert.equal(moodFor({ ...base, pendingCommand: "Bash · rm -rf dist" }), "sideeye");
  assert.equal(moodFor({ ...base, riskyUntil: 2000 }), "sideeye");
  assert.equal(moodFor({ ...base, plan: { usedPct: 100, resetsAt: 5000 } }), "asleep");
  assert.equal(moodFor({ ...base, plan: { usedPct: 100, resetsAt: 500 } }), null);
});

test("today's receipt counts today and nothing else", () => {
  const now = new Date(2026, 11, 17, 15, 0);
  const at = (day, h, m = 0) => Math.floor(new Date(2026, 11, day, h, m).getTime() / 1000);
  const turn = (start, end, files) => ({ agent: "integration_claude", project: "p", start, end, filesChanged: files, linesAdded: 10, linesRemoved: 2, commandsRun: 3, questions: 0 });
  const history = {
    prefs: { ...DEFAULT_PREFS },
    turns: [turn(at(16, 10), at(16, 12), 99), turn(at(17, 9), at(17, 11), 5), turn(at(17, 10), at(17, 12), 7)],
    decisions: [
      { agent: "a", date: at(16, 10), decision: "allow" },
      { agent: "a", date: at(17, 9), decision: "allow" },
      { agent: "a", date: at(17, 10), decision: "always" },
      { agent: "a", date: at(17, 11), decision: "deny" },
    ],
  };
  const day = summarizeDay(history, now);
  assert.equal(day.minutes, 180); // the overlapping hour counts once
  assert.equal(day.sessions, 2);
  assert.equal(day.files, 12);
  assert.equal(day.approvals, 2);
  assert.equal(day.denied, 1);
  assert.equal(summarizeDay({ ...history, turns: [] }, now), null);
});

// ── The first-run hello ───────────────────────────────────────────────────────

beforeEach(() => {
  State.pendingApproval = null;
  State.paused = false;
  Hello.active = false;
  Hello.answer = null;
});

test("answering Tock's hello sends nothing to the permission bridge", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    calls.length = 0;
    Hello.start();
    assert.equal(takeover(), "hello");
    Hello.reply("allow");
    assert.equal(State.pendingApproval, null);
    assert.deepEqual(calls.filter((c) => JSON.stringify(c).includes("approval")), []);
    mock.timers.tick(Hello.replyMs);
    assert.equal(takeover(), null);
  } finally {
    mock.timers.reset();
  }
});

test("a real request takes the card from the hello, and Hello.reply leaves it waiting", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    Hello.start();
    const req = { requestId: "r1", sessionId: "s", pillId: "integration_claude", tool: "Bash", command: "Bash · npm publish" };
    State.pendingApproval = req;
    assert.equal(takeover(), "approval");
    calls.length = 0;
    Hello.reply("allow");
    assert.equal(State.pendingApproval, req);
    assert.deepEqual(calls.filter((c) => JSON.stringify(c).includes("approval")), []);
  } finally {
    mock.timers.runAll();
    mock.timers.reset();
  }
});

test("a question is not a takeover: it keeps its own picker", () => {
  State.pendingApproval = { requestId: "q", sessionId: "s", pillId: "p", tool: "AskUserQuestion", command: "", questions: [] };
  assert.equal(takeover(), null);
});
