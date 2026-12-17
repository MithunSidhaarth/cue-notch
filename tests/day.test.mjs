import { test } from "node:test";
import assert from "node:assert/strict";
import { classTimes, icsEvents, joinLink } from "../src/core/day.ts";
import { verdict, percent } from "../src/core/bunk.ts";

const at = (y, mo, d, h = 0, m = 0) => new Date(y, mo - 1, d, h, m).getTime();
const cal = (...lines) => ["BEGIN:VCALENDAR", ...lines, "END:VCALENDAR"].join("\r\n");
const ev = (...lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");

test("a class falls on its weekdays only", () => {
  const list = [{ name: "DBMS", room: "304", days: [4], at: "10:30" }];
  // 17 Dec 2026 is a Thursday.
  assert.deepEqual(classTimes(list, at(2026, 12, 17), at(2026, 12, 19)).map((x) => x.at), [at(2026, 12, 17, 10, 30)]);
  assert.equal(classTimes(list, at(2026, 12, 17, 11), at(2026, 12, 19)).length, 0);
});

test("a single calendar event, with its meeting link", () => {
  const text = cal(ev("SUMMARY:Standup\\, team", "DTSTART:20261217T100000", "DESCRIPTION:Join https://meet.google.com/abc-defg-hij now"));
  const [e] = icsEvents(text, at(2026, 12, 17), at(2026, 12, 18));
  assert.equal(e.title, "Standup, team");
  assert.equal(e.join, "https://meet.google.com/abc-defg-hij");
});

test("weekly repeats land on their days, minus exceptions", () => {
  const text = cal(ev("UID:a", "SUMMARY:OS", "DTSTART:20261201T090000", "RRULE:FREQ=WEEKLY;BYDAY=TU,TH", "EXDATE:20261215T090000"));
  const days = icsEvents(text, at(2026, 12, 14), at(2026, 12, 19)).map((x) => new Date(x.at).getDate());
  assert.deepEqual(days, [17]);
});

test("a moved occurrence replaces the original", () => {
  const text = cal(
    ev("UID:a", "SUMMARY:OS", "DTSTART:20261201T090000", "RRULE:FREQ=WEEKLY"),
    ev("UID:a", "SUMMARY:OS", "DTSTART:20261215T140000", "RECURRENCE-ID:20261215T090000"),
  );
  assert.deepEqual(icsEvents(text, at(2026, 12, 15), at(2026, 12, 16)).map((x) => x.at), [at(2026, 12, 15, 14)]);
});

test("COUNT and UNTIL end a repeat", () => {
  const text = cal(ev("SUMMARY:x", "DTSTART:20261201T090000", "RRULE:FREQ=DAILY;COUNT=3"));
  assert.equal(icsEvents(text, at(2026, 12, 1), at(2026, 12, 30)).length, 3);
  const until = cal(ev("SUMMARY:x", "DTSTART:20261201T090000", "RRULE:FREQ=DAILY;UNTIL=20261202T235959"));
  assert.equal(icsEvents(until, at(2026, 12, 1), at(2026, 12, 30)).length, 2);
});

test("all-day and cancelled events are left out, alarms do not leak", () => {
  const text = cal(
    ev("SUMMARY:Holiday", "DTSTART;VALUE=DATE:20261217"),
    ev("SUMMARY:Off", "DTSTART:20261217T100000", "STATUS:CANCELLED"),
    ev("SUMMARY:Real", "DTSTART:20261217T110000", "BEGIN:VALARM", "DESCRIPTION:https://zoom.us/j/1", "END:VALARM"),
  );
  const list = icsEvents(text, at(2026, 12, 17), at(2026, 12, 18));
  assert.deepEqual(list.map((x) => [x.title, x.join]), [["Real", null]]);
});

test("only known call services count as a Join link", () => {
  assert.equal(joinLink("see https://evil.example/zoom.us/j/1"), null);
  assert.equal(joinLink("https://us02web.zoom.us/j/123?pwd=x"), "https://us02web.zoom.us/j/123?pwd=x");
});

test("can I bunk", () => {
  assert.deepEqual(verdict({ name: "", attended: 18, held: 20 }, 75), { kind: "safe", miss: 4 });
  assert.deepEqual(verdict({ name: "", attended: 3, held: 4 }, 75), { kind: "safe", miss: 0 });
  assert.deepEqual(verdict({ name: "", attended: 10, held: 16 }, 75), { kind: "short", attend: 8 });
  assert.deepEqual(verdict({ name: "", attended: 0, held: 0 }, 75), { kind: "none" });
  assert.equal(percent({ name: "", attended: 2, held: 3 }), 66);
});
