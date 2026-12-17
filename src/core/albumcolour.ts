// The cover that is playing, for the closed notch's lyrics: blurred as the
// notch's background (--sing-art), and its colour (--sing) where there is none.

const AMBER = "255, 176, 0";

function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function rgb(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `${f(0)}, ${f(8)}, ${f(4)}`;
}

/**
 * The most colourful hue of some RGBA pixels, light enough to read on a dark
 * notch, as "r, g, b". Amber for a cover with no colour in it.
 */
export function colourOf(pixels: ArrayLike<number>): string {
  const bins = Array.from({ length: 12 }, () => ({ weight: 0, x: 0, y: 0, s: 0 }));
  let seen = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    seen++;
    const [h, s, l] = hsl(pixels[i], pixels[i + 1], pixels[i + 2]);
    const w = s * (1 - Math.abs(2 * l - 1));
    if (w < 0.12) continue;
    const bin = bins[Math.floor(h / 30) % 12];
    bin.weight += w;
    bin.x += w * Math.cos((h * Math.PI) / 180);
    bin.y += w * Math.sin((h * Math.PI) / 180);
    bin.s += w * s;
  }
  const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (!seen || best.weight < seen * 0.01) return AMBER;
  const h = ((Math.atan2(best.y, best.x) * 180) / Math.PI + 360) % 360;
  return rgb(h, Math.min(0.95, Math.max(0.6, best.s / best.weight)), 0.66);
}

let asked: string | null | undefined;

/** Sets --sing from the cover at `url` (a data URL), or back to amber. Cheap to call often. */
export function tintFrom(url: string | null) {
  if (url === asked) return;
  asked = url;
  const root = document.documentElement.style;
  const set = (c: string, art = "none") => {
    root.setProperty("--sing", c);
    root.setProperty("--sing-art", art);
  };
  if (!url) return set(AMBER);
  const img = new Image();
  img.onload = () => {
    if (asked !== url) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return set(AMBER);
    ctx.drawImage(img, 0, 0, 24, 24);
    try {
      const colour = colourOf(ctx.getImageData(0, 0, 24, 24).data);
      // Blurred once here, small: a live CSS blur would be paid for on every frame.
      const soft = document.createElement("canvas");
      soft.width = 192;
      soft.height = 48;
      const sctx = soft.getContext("2d");
      if (!sctx) return set(colour);
      sctx.filter = "blur(14px) saturate(1.35)";
      const side = 248;
      sctx.drawImage(img, -28, (48 - side) / 2, side, side);
      set(colour, `url("${soft.toDataURL("image/jpeg", 0.8)}")`);
    } catch {
      set(AMBER);
    }
  };
  img.onerror = () => { if (asked === url) set(AMBER); };
  img.src = url;
}
