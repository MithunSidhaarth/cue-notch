import { test } from "node:test";
import assert from "node:assert/strict";
import { fitImage, jpegPdf } from "../src/core/fit.ts";

const encoder = (full) => async (scale, q) => ({ length: Math.round(full * scale * scale * q) });

test("full size when some quality fits", async () => {
  const out = await fitImage(encoder(300_000), 200_000);
  assert.ok(out.length <= 200_000 && out.length > 185_000);
});

test("shrinks the picture when quality alone is not enough", async () => {
  const out = await fitImage(encoder(5_000_000), 200_000);
  assert.ok(out.length <= 200_000 && out.length > 100_000);
});

test("says so when nothing fits", async () => {
  assert.equal(await fitImage(encoder(1e12), 100_000), null);
});

test("the PDF's xref points at its objects", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = jpegPdf([{ jpeg, px: [2, 2], pt: [595, 842] }, { jpeg, px: [2, 2], pt: [595, 842] }]);
  const s = Buffer.from(pdf).toString("latin1");
  assert.match(s, /^%PDF-1\.4/);
  assert.match(s, /\/Count 2/);
  const start = Number(s.match(/startxref\n(\d+)/)[1]);
  assert.equal(s.slice(start, start + 4), "xref");
  const rows = s.slice(start).match(/(\d{10}) 00000 n/g);
  assert.equal(rows.length, 8);
  rows.forEach((row, i) => assert.equal(s.slice(Number(row.slice(0, 10))).startsWith(`${i + 1} 0 obj`), true));
});
