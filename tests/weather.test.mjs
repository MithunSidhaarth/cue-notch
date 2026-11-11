// The Today tile's weather line (src/core/weather.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { weatherLine, weatherWord } from "../src/core/weather.ts";

test("WMO codes read as words", () => {
  assert.equal(weatherWord(0), "Clear");
  assert.equal(weatherWord(2), "Partly cloudy");
  assert.equal(weatherWord(63), "Rain");
  assert.equal(weatherWord(81), "Rain");
  assert.equal(weatherWord(95), "Thunderstorm");
  assert.equal(weatherWord(99), "Thunderstorm");
  assert.equal(weatherWord(20), "");
});

test("the line rounds and drops an unknown word", () => {
  assert.equal(weatherLine({ temp: 23.6, code: 1, high: 29.2, low: 20.5 }), "24° Partly cloudy · 29° / 21°");
  assert.equal(weatherLine({ temp: 10, code: 20, high: 12, low: 8 }), "10° · 12° / 8°");
});

test("a release is newer only when its version is higher", async () => {
  const { newer } = await import("../src/core/moments.ts");
  assert.equal(newer("0.4.1", "0.4.0"), true);
  assert.equal(newer("0.10.0", "0.9.9"), true);
  assert.equal(newer("0.4.0", "0.4.0"), false);
  assert.equal(newer("0.3.9", "0.4.0"), false);
});
