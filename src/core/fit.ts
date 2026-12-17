// Fit to upload: get a photo or a PDF under the size a form asks for. The
// encoding is the webview's; what to try, and writing the PDF, is here.

export type Encode = (scale: number, quality: number) => Promise<Uint8Array>;

/**
 * The best-looking encoding that is at most `max` bytes: full size at the
 * highest quality that fits, and only then smaller pictures. Null if even a
 * tenth of the size does not fit.
 */
export async function fitImage(encode: Encode, max: number): Promise<Uint8Array | null> {
  for (let scale = 1; scale >= 0.1; scale *= 0.8) {
    const low = await encode(scale, 0.5);
    if (low.length > max) continue;
    let best = low;
    let lo = 0.5;
    let hi = 0.95;
    for (let i = 0; i < 5; i++) {
      const q = (lo + hi) / 2;
      const out = await encode(scale, q);
      if (out.length <= max) {
        best = out;
        lo = q;
      } else hi = q;
    }
    return best;
  }
  return null;
}

export interface Page {
  jpeg: Uint8Array;
  /** Pixels of the picture. */
  px: [number, number];
  /** Points (1/72 inch) the page measures. */
  pt: [number, number];
}

/** A PDF with one JPEG filling each page. */
export function jpegPdf(pages: Page[]): Uint8Array {
  const text = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const put = (x: string | Uint8Array) => {
    const b = typeof x === "string" ? text.encode(x) : x;
    parts.push(b);
    size += b.length;
  };
  const obj = (n: number, body: string, stream?: Uint8Array) => {
    offsets[n] = size;
    put(`${n} 0 obj\n${body}\n`);
    if (stream) {
      put("stream\n");
      put(stream);
      put("\nendstream\n");
    }
    put("endobj\n");
  };
  const num = (v: number) => String(Math.round(v * 100) / 100);
  put("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    const [w, h] = p.pt.map(num);
    const draw = text.encode(`q ${w} 0 0 ${h} 0 0 cm /I Do Q`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R /Resources << /XObject << /I ${n + 2} 0 R >> >> >>`);
    obj(n + 1, `<< /Length ${draw.length} >>`, draw);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.px[0]} /Height ${p.px[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const xref = size;
  const count = 3 + pages.length * 3;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  put(`${table}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const b of parts) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}
