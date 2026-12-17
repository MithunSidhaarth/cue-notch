import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateWords, parseLrc, sungLine } from "../src/core/moments.ts";
import { colourOf } from "../src/core/albumcolour.ts";

const lines = parseLrc("[00:05.00]one two three\n[00:10.00]\n[00:20.00]last line");

test("no line before the first one or in a pause", () => {
  assert.equal(sungLine(lines, 2), null);
  assert.equal(sungLine(lines, 12), null);
  assert.equal(sungLine([], 12), null);
});

test("a line knows when it ends", () => {
  assert.deepEqual(sungLine(lines, 7), { text: "one two three", start: 5, end: 10 });
  assert.deepEqual(sungLine(lines, 25), { text: "last line", start: 20, end: 26 });
});

test("words follow one another inside their line", () => {
  const w = estimateWords("one two three", 5, 10);
  assert.equal(w.map((x) => x.text).join(""), "one two three");
  assert.equal(w[0].start, 5);
  assert.ok(w[0].end === w[1].start && w[1].end === w[2].start);
  assert.ok(w[2].end <= 10);
  assert.ok(w[2].end - w[2].start > w[0].end - w[0].start);
});

test("a short line before a long gap is not stretched over it", () => {
  const w = estimateWords("oh", 0, 30);
  assert.ok(w[0].end < 2);
});

test("a fast line still fits before the next one", () => {
  const w = estimateWords("a lot of words to get through very quickly indeed", 0, 2);
  assert.ok(w.at(-1).end <= 2);
});

const solid = (r, g, b) => Array.from({ length: 64 }, () => [r, g, b, 255]).flat();

test("a green cover gives green, light enough to read", () => {
  const [r, g, b] = colourOf(solid(10, 90, 30)).split(", ").map(Number);
  assert.ok(g > r && g > b && g > 180);
});

test("a cover with no colour gives amber", () => {
  assert.equal(colourOf(solid(120, 120, 120)), "255, 176, 0");
  assert.equal(colourOf([]), "255, 176, 0");
});
