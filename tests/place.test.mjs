import { test } from "node:test";
import assert from "node:assert/strict";
import { dragTo, shiftFor } from "../src/island/place.ts";

test("a dragged notch reaches the corner and no further", () => {
  assert.equal(dragTo(0, 5000, 300, 1920), 810);
  assert.equal(dragTo(0, -5000, 300, 1920), -810);
});

test("it snaps back to the middle when let go nearby", () => {
  assert.equal(dragTo(400, -390, 300, 1920), 0);
  assert.equal(dragTo(400, -300, 300, 1920), 100);
});

test("the island takes up what the window could not move", () => {
  assert.equal(shiftFor(810, 420, 300, 1080), 390);
  // Opened, it slides back in far enough to fit.
  assert.equal(shiftFor(810, 420, 980, 1080), 50);
  assert.equal(shiftFor(0, 0, 300, 1080), 0);
});
