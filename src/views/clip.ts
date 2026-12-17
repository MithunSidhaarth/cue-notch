// Lyric clip: fifteen seconds of the song's words as a vertical video, with
// Tock, saved to Downloads. Picture only — Cue never records the audio.

import { h, clear } from "./dom";
import { Bridge } from "../core/bridge";
import { Spotify, currentArtwork, isAd, spotifyPosition } from "../core/spotify";
import { lyricAt, type LyricLine } from "../core/moments";
import { Yours } from "../core/yours";
import { TockEngine } from "../avatar/tock";
import { songLines } from "./song";
import { hold, release } from "./typing";
import { t, tl } from "../i18n/i18n";
import type { ViewActions } from "./views";
import type { HomePage } from "./home-pages";

const W = 720;
const H = 1280;
export const CLIP_SECONDS = 15;

/** `text` broken into lines no wider than `max`, at most `rows` of them. */
export function wrap(text: string, measure: (s: string) => number, max: number, rows: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (!line || measure(next) <= max) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length > rows) return [...out.slice(0, rows - 1), `${out[rows - 1]}…`];
  return out;
}

interface Scene {
  title: string;
  artist: string;
  art: HTMLImageElement | null;
  lines: LyricLine[];
}

function draw(ctx: CanvasRenderingContext2D, scene: Scene, at: number, tock: TockEngine) {
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#1b1230");
  bg.addColorStop(1, "#06070b");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  if (scene.art) {
    ctx.save();
    ctx.filter = "blur(60px) brightness(0.45)";
    ctx.drawImage(scene.art, -H / 4, -100, H + 200, H + 200);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(W / 2 - 190, 130, 380, 380, 32);
    ctx.clip();
    ctx.drawImage(scene.art, W / 2 - 190, 130, 380, 380);
    ctx.restore();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const fit = (s: string) => wrap(s, (x) => ctx.measureText(x).width, W - 120, 1)[0] ?? "";
  ctx.fillStyle = "#fff";
  ctx.font = '600 40px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(fit(scene.title), W / 2, 545);
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = '400 30px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(fit(scene.artist), W / 2, 600);

  const now = lyricAt(scene.lines, at + 0.2);
  const next = scene.lines.find((l) => l.at > at + 0.2 && l.text && l.text !== now)?.text ?? "";
  ctx.font = '700 54px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = "#fff";
  let y = 710;
  for (const row of wrap(now, (x) => ctx.measureText(x).width, W - 110, 4)) {
    ctx.fillText(row, W / 2, y);
    y += 70;
  }
  ctx.font = '600 36px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  y += 26;
  for (const row of wrap(next, (x) => ctx.measureText(x).width, W - 140, 2)) {
    ctx.fillText(row, W / 2, y);
    y += 48;
  }

  ctx.save();
  ctx.translate(W / 2 - 96, H - 205);
  tock.draw(ctx, 192, 144);
  ctx.restore();
}

function videoType(): { mime: string; ext: "mp4" | "webm" } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const [mime, ext] of [["video/mp4;codecs=avc1", "mp4"], ["video/mp4", "mp4"], ["video/webm;codecs=vp9", "webm"], ["video/webm", "webm"]] as const) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  }
  return null;
}

export function buildClipPage(actions: ViewActions): HomePage {
  const canvas = h("canvas", { class: "hm-clip-canvas" });
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const tock = new TockEngine();
  tock.setDancing(true);
  let scene: Scene = { title: "", artist: "", art: null, lines: [] };
  let start = 0;
  let recording: { from: number; stop: () => void } | null = null;
  let frame = 0;
  let last = 0;

  const song = h("b", { class: "hm-ell" });
  const status = h("div", { class: "hm-status" });
  const picks = h("div", { class: "hm-picks" });
  const make = h("button", { class: "hm-btn acc", onclick: () => (recording ? recording.stop() : record()) });
  const el = h(
    "div",
    { class: "hm-pg hm-clip-pg" },
    h("section", { class: "hm-tile hm-clip-view" }, canvas),
    h("section", { class: "hm-tile" }, h("div", { class: "hm-th" }, h("span", { text: tl("Lyric clip") })), h("div", { class: "hm-tb" }, song, h("div", { class: "hm-lab", text: tl("Start from") }), picks, h("div", { class: "hm-row2" }, make), status)),
  );

  const visible = () => el.classList.contains("on") && el.offsetParent !== null;
  function loop(now: number) {
    if (!visible() && !recording) {
      frame = 0;
      return;
    }
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    tock.bodyColor = Yours.rgb;
    tock.update(dt);
    if (ctx) draw(ctx, scene, recording ? start + (now - recording.from) / 1000 : start, tock);
    frame = requestAnimationFrame(loop);
  }

  function choose() {
    clear(picks);
    for (const l of scene.lines.filter((x) => x.text).slice(0, 80)) {
      picks.append(h("button", { class: Math.abs(l.at - 0.2 - start) < 0.01 ? "hm-pick-line on" : "hm-pick-line", text: l.text, onclick: () => {
        if (recording) return;
        start = Math.max(0, l.at - 0.2);
        choose();
      } }));
    }
    picks.querySelector(".on")?.scrollIntoView({ block: "nearest" });
    make.textContent = recording ? t("Stop") : t("Make a {n} second clip", { n: CLIP_SECONDS });
    make.style.opacity = scene.lines.length ? "" : "0.4";
  }

  function record() {
    const type = videoType();
    if (!scene.lines.length || !type) return;
    actions.blip();
    const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type.mime, videoBitsPerSecond: 4_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onstop = async () => {
      window.clearTimeout(timer);
      recording = null;
      release();
      choose();
      try {
        const bytes = new Uint8Array(await new Blob(chunks, { type: type.mime }).arrayBuffer());
        const name = await Bridge.saveMadeFile(`${scene.title || t("Lyric clip")} clip.${type.ext}`, bytes);
        status.textContent = t("Done: {name}, in Downloads. Add the song when you post it.", { name });
      } catch (err) {
        console.error("[cue] clip", err);
        status.textContent = t("I couldn't save the clip.");
      }
    };
    hold();
    const timer = window.setTimeout(() => rec.state !== "inactive" && rec.stop(), CLIP_SECONDS * 1000);
    recording = { from: performance.now(), stop: () => rec.state !== "inactive" && rec.stop() };
    rec.start();
    status.textContent = t("Recording…");
    choose();
    if (!frame) frame = requestAnimationFrame(loop);
  }

  let asked = "";
  async function load() {
    const track = Spotify.state.track;
    if (!frame) frame = requestAnimationFrame(loop);
    if (recording) return;
    if (!track || isAd(track)) {
      scene = { title: "", artist: "", art: null, lines: [] };
      asked = "";
      song.textContent = t("Nothing playing");
      status.textContent = t("Play a song first, then come back.");
      choose();
      return;
    }
    const key = `${track.title}|${track.artist}`;
    song.textContent = `${track.title} · ${track.artist}`;
    if (key === asked && scene.lines.length) return;
    asked = key;
    status.textContent = t("Finding the lyrics…");
    scene = { title: track.title, artist: track.artist, art: null, lines: [] };
    choose();
    const art = currentArtwork();
    if (art) {
      const img = new Image();
      img.onload = () => {
        if (asked === key) scene.art = img;
      };
      img.src = art;
    }
    const lines = await songLines().catch(() => []);
    if (asked !== key || recording) return;
    scene.lines = lines;
    status.textContent = lines.length ? "" : t("I couldn't find timed lyrics for this song.");
    const pos = spotifyPosition(Spotify.state, Date.now());
    const here = [...lines].reverse().find((l) => l.text && l.at <= pos) ?? lines.find((l) => l.text);
    start = here ? Math.max(0, here.at - 0.2) : 0;
    choose();
  }

  return { el, shown: () => void load(), sync() {} };
}
