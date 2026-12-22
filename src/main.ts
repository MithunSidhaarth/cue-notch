// Entry point: boot the bridge, wire the island, start the greeting.

import "./style.css";
import { Bridge, IS_TAURI, onEvent } from "./core/bridge";
import { Sound } from "./core/sound";
import { State, type Settings } from "./core/state";
import { Island } from "./island/island";
import { registerHookHandlers } from "./island/hooks";
import { registerIntegrationHandlers, refreshConfigured } from "./island/integrations";
import { registerShortcutHandlers } from "./island/shortcuts";
import { applySpotify, registerSpotifyHandlers } from "./island/spotify";
import { registerLiveHandlers, notice } from "./island/live";
import { registerV1 } from "./island/v1";
import { registerExtras } from "./views/extras";
import { registerVoice } from "./voice/voice";
import { setCueFace } from "./voice/eleven";
import { isMusicPill } from "./core/spotify";
import { Recap } from "./recap/recap";
import { Hello } from "./core/hello";
import { onLanguageChange, resolveLanguage, setLanguage, systemLanguages, t } from "./i18n/i18n";

/** Shows the language Settings asks for ("" = the system's, when Cue has it). */
function applyLanguage() {
  setLanguage(resolveLanguage(State.settings.language, systemLanguages()));
}

/** Whether this version's notice was already shown (kept across restarts). */
function told(version: string, set = false): boolean {
  const key = `cue-update-told-${version}`;
  try {
    if (set) localStorage.setItem(key, "1");
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

async function main() {
  const root = document.getElementById("root");
  if (!root) return;

  void Sound.preload();

  // Warm the display webfonts at startup. Both are font-display:block, so the
  // first use otherwise shows invisible text and a raster hitch while the file
  // decodes — Unbounded on the first Cinema frame (700/900), Anton on a view
  // heading. This is off the open's critical path: they decode well before
  // anything that needs them is shown.
  void document.fonts?.load('700 30px "Unbounded"');
  void document.fonts?.load('900 64px "Unbounded"');
  void document.fonts?.load('400 17px "Anton"');

  const island = new Island(root);
  // Dev only: a handle for inspecting/driving the island from a dev server
  // (`npm run dev` or `tauri dev`, e.g. perf measurement). import.meta.env.DEV is
  // true only under Vite dev; the production `tauri build` strips this. Named
  // __island to avoid the window.island that the #island element already shadows.
  if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
    (window as unknown as { __island: Island }).__island = island;
  }

  const boot = await Bridge.boot();
  if (boot) {
    State.settings = { ...State.settings, ...boot.settings };
  }
  // A language change redraws the island in place: the texts given as tl(…)
  // relabel themselves (views/dom.ts) and the views redraw the rest on this
  // sync. Nothing is rebuilt, so tasks, steps and the chat stay as they are.
  onLanguageChange(() => State.notify());
  applyLanguage();
  // Rust shows the tray and its errors in the same language as the webview.
  void Bridge.setSystemLanguages(systemLanguages());
  island.applySettings();
  State.loadIntegrationTasks();
  if (boot && !boot.cursorPoll) island.followPageCursor();

  await onEvent<{ x: number; y: number }>("cursor", ({ x, y }) => island.onCursor(x, y));
  await onEvent<boolean>("pointer-inside", (inside) => island.setPointerInside(inside));
  await onEvent<boolean>("system-quiet", (quiet) => { State.systemQuiet = quiet; });

  /** Pause has to reach Rust too, or the pollers keep calling out. */
  const setPaused = (on: boolean) => {
    if (State.paused === on) return;
    State.paused = on;
    void Bridge.setPaused(on);
  };

  await onEvent<string>("tray", (what) => {
    switch (what) {
      case "settings":
        setPaused(false);
        island.alert("settings");
        break;
      case "open":
        setPaused(false);
        island.alert(State.defaultView());
        break;
      case "recap":
        setPaused(false);
        void Recap.open(island);
        break;
      case "pause":
        setPaused(!State.paused);
        if (State.paused) island.fsm.forceHidden();
        else island.reveal();
        break;
    }
  });

  await onEvent<null>("screen-changed", () => void Bridge.reposition());

  // Settings → Reload sounds: read the sounds folder again, and let them hear it.
  await onEvent<null>("sounds-changed", () => {
    void Sound.reload().then(() => Sound.play("pop"));
  });

  // The settings window writes preferences; apply them here without a restart.
  await onEvent<Settings>("settings-changed", (s) => {
    const previousMain = State.mainPillId;
    State.settings = { ...State.settings, ...s };
    applyLanguage();
    island.applySettings();
    State.loadIntegrationTasks();
    // A new main tool comes to the front, as on macOS.
    if (State.mainPillId !== previousMain) State.setFocus(State.mainPillId);
    void refreshConfigured();
  });

  registerHookHandlers(island);
  registerIntegrationHandlers(island);
  registerShortcutHandlers(island, () => setPaused(false));
  registerSpotifyHandlers(island);
  const liveHost = { peek: (ms: number) => island.peekLive(ms), resize: () => island.liveResized() };
  registerLiveHandlers(liveHost);
  registerV1();
  registerExtras(liveHost);
  registerVoice({ ...liveHost, alert: (v) => island.alert(v) });
  setCueFace({
    mood: (m) => island.voiceMood(m),
    pulse: (level, user) => island.voicePulse(level, user),
    emote: (e) => island.emote(e),
    eye: (e) => island.voiceEye(e),
  });
  // Rust may have read Spotify before this page listened: ask once.
  if (State.settings.activeIntegrations.some(isMusicPill)) {
    void Bridge.spotifyRefresh().then((s) => s && applySpotify(island, s));
  }

  // Monday recap: app start (greeting over), an agent starting work, waking up.
  const checkRecap = () => void Recap.check(island);
  Hello.onReply = (d) => island.emote(d === "allow" ? "love" : "annoyed");
  island.onGreetingDone = () => {
    // Once ever: Tock asks to say hi, so Y and N are learned before they matter.
    if (Hello.shouldShow()) {
      window.setTimeout(() => {
        if (!Hello.shouldShow()) return;
        Hello.start();
        island.alert("home");
      }, 500);
    } else checkRecap();
  };
  island.onWake = checkRecap;
  await onEvent<null>("recap-check", checkRecap);

  island.launch();

  // "A newer Cue is out": a minute after start, then twice a day. Said once per
  // version; a click opens the download page.
  const askForUpdate = async () => {
    if (State.settings.plus?.updateCheck === false || State.paused) return;
    const found = await Bridge.checkForUpdate();
    if (!found || told(found.version)) return;
    told(found.version, true);
    notice(t("Cue {version} is out. Click to download.", { version: found.version }), {
      onClick: () => void Bridge.openUrl(found.url),
      ms: 12000,
    });
  };
  window.setTimeout(() => void askForUpdate(), 60_000);
  window.setInterval(() => void askForUpdate(), 12 * 60 * 60_000);

  // In a plain browser there is no wake strip behind the cursor: make the whole
  // page wake the island so the visuals can be checked with `npm run dev`.
  if (!IS_TAURI) {
    document.addEventListener("click", () => Sound.resume(), { once: true });
  }
}

void main();
