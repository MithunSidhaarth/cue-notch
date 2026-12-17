// Fit to upload: pick a photo or a PDF, pick the limit, get a copy that fits
// in Downloads. Everything happens on this PC.

import { h, clear } from "./dom";
import { Bridge } from "../core/bridge";
import { State } from "../core/state";
import { fitImage, jpegPdf, type Page } from "../core/fit";
import { hold, release } from "./typing";
import { t, tl } from "../i18n/i18n";
import type { ViewActions } from "./views";
import type { HomePage } from "./home-pages";

type Target = { kb: number; passport?: boolean };
const TARGETS: Target[] = [{ kb: 100 }, { kb: 200 }, { kb: 500 }, { kb: 1024 }, { kb: 100, passport: true }];
/** 35 × 45 mm at 300 dpi. */
const PASSPORT: [number, number] = [413, 531];

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`);

async function jpegOf(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
  if (!blob) throw new Error("encode");
  return new Uint8Array(await blob.arrayBuffer());
}

/** `source` drawn at w×h on white (JPEG has no transparency), cropped to fill. */
function paint(source: CanvasImageSource, sw: number, sh: number, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  const k = Math.max(canvas.width / sw, canvas.height / sh);
  const cw = canvas.width / k;
  const ch = canvas.height / k;
  ctx.drawImage(source, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function shrinkImage(file: File, target: Target): Promise<Uint8Array | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const [w, h] = target.passport ? PASSPORT : [bitmap.width, bitmap.height];
  try {
    return await fitImage((scale, q) => jpegOf(paint(bitmap, bitmap.width, bitmap.height, w * scale, h * scale), q), target.kb * 1024);
  } finally {
    bitmap.close();
  }
}

async function shrinkPdf(file: File, max: number, progress: (page: number, of: number) => void): Promise<Uint8Array | null> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, disableFontFace: true }).promise;
  try {
    // Room for the PDF's own wrapping, shared evenly between the pages.
    const each = Math.floor((max - 600 - 400 * doc.numPages) / doc.numPages);
    if (each < 4096) return null;
    const pages: Page[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      progress(n, doc.numPages);
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const view = page.getViewport({ scale: Math.min(2.5, 2400 / Math.max(base.width, base.height)) });
      const full = document.createElement("canvas");
      full.width = Math.round(view.width);
      full.height = Math.round(view.height);
      await page.render({ canvasContext: full.getContext("2d")!, viewport: view, background: "#fff" }).promise;
      let px: [number, number] = [full.width, full.height];
      const jpeg = await fitImage(async (scale, q) => {
        const c = paint(full, full.width, full.height, full.width * scale, full.height * scale);
        const out = await jpegOf(c, q);
        if (out.length <= each) px = [c.width, c.height];
        return out;
      }, each);
      if (!jpeg) return null;
      pages.push({ jpeg, px: dimensions(jpeg) ?? px, pt: [base.width, base.height] });
    }
    return jpegPdf(pages);
  } finally {
    void doc.destroy();
  }
}

/** Width and height from a JPEG's frame header. */
function dimensions(jpeg: Uint8Array): [number, number] | null {
  for (let i = 2; i + 9 < jpeg.length;) {
    if (jpeg[i] !== 0xff) return null;
    const marker = jpeg[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return [(jpeg[i + 7] << 8) | jpeg[i + 8], (jpeg[i + 5] << 8) | jpeg[i + 6]];
    i += 2 + ((jpeg[i + 2] << 8) | jpeg[i + 3]);
  }
  return null;
}

export function buildFitPage(actions: ViewActions): HomePage {
  let file: File | null = null;
  let target = TARGETS[1];
  let busy = false;
  const input = h("input", { type: "file", accept: "image/*,.pdf,application/pdf" });
  input.style.display = "none";
  let picking = false;
  const settle = () => {
    if (!picking) return;
    picking = false;
    release();
  };
  input.addEventListener("cancel", settle);
  input.addEventListener("change", () => {
    settle();
    file = input.files?.[0] ?? null;
    status.textContent = "";
    draw();
  });
  const picked = h("b", { class: "hm-ell" });
  const pickedSub = h("span", { class: "hm-sub" });
  const pick = h("button", { class: "hm-drop hm-pick", onclick: () => {
    if (busy) return;
    actions.blip();
    // The file dialog takes the mouse: the notch must still be here after it.
    if (!picking) {
      picking = true;
      hold();
    }
    input.value = "";
    input.click();
  } }, picked, pickedSub);
  const chips = h("div", { class: "hm-chips" });
  const status = h("div", { class: "hm-status" });
  const go = h("button", { class: "hm-btn acc", text: tl("Make it fit"), onclick: () => void run() });

  async function run() {
    if (!file || busy) return;
    const f = file;
    const to = target;
    const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    if (pdf && to.passport) {
      status.textContent = t("A passport photo needs a photo, not a PDF.");
      return;
    }
    if (!to.passport && f.size <= to.kb * 1024) {
      status.textContent = t("It's already {size}. Upload it as it is.", { size: size(f.size) });
      return;
    }
    busy = true;
    draw();
    status.textContent = t("Working on it…");
    try {
      const out = pdf ? await shrinkPdf(f, to.kb * 1024, (n, of) => (status.textContent = t("Page {n} of {of}…", { n, of }))) : await shrinkImage(f, to);
      if (!out) status.textContent = t("I can't get it that small and keep it readable. Try a bigger limit.");
      else {
        const stem = f.name.replace(/\.[^.]+$/, "");
        const name = `${stem} ${to.passport ? "passport" : `${to.kb}kb`}.${pdf ? "pdf" : "jpg"}`;
        const saved = await Bridge.saveMadeFile(name, out);
        status.textContent = t("Done: {name} ({size}), in Downloads.", { name: saved, size: size(out.length) });
      }
    } catch (err) {
      console.error("[cue] fit", err);
      status.textContent = t("I couldn't open that file.");
    }
    busy = false;
    draw();
  }

  function draw() {
    picked.textContent = file ? file.name : t("Pick a photo or a PDF");
    pickedSub.textContent = file ? size(file.size) : t("Nothing leaves this PC");
    go.style.opacity = file && !busy ? "" : "0.4";
    clear(chips);
    for (const x of TARGETS) {
      chips.append(h("button", {
        class: x === target ? "hm-chip on" : "hm-chip",
        text: x.passport ? t("Passport photo") : t("Under {size}", { size: x.kb >= 1024 ? "1 MB" : `${x.kb} KB` }),
        onclick: () => {
          if (busy) return;
          actions.blip();
          target = x;
          draw();
        },
      }));
    }
  }

  const el = h(
    "div",
    { class: "hm-pg hm-fit-pg" },
    h("section", { class: "hm-tile" }, h("div", { class: "hm-th" }, h("span", { text: tl("Fit to upload") })), h("div", { class: "hm-tb" }, pick, input)),
    h("section", { class: "hm-tile" }, h("div", { class: "hm-th" }, h("span", { text: tl("How small?") })), h("div", { class: "hm-tb" }, chips, h("div", { class: "hm-row2" }, go), status)),
  );
  return {
    el,
    shown: draw,
    sync() {
      if (State.view !== "home") settle();
    },
  };
}
