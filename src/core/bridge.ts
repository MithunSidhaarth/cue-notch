// Thin wrapper over the Tauri commands/events. Every call is a no-op when the
// page is opened in a plain browser, so the island can be iterated on with
// `npm run dev` alone.

import type { GlowLine, GlowNow } from "./moments";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { Settings } from "./state";
import type { RecapHistory, RecapPrefs } from "../recap/summary";
import type { SpotifyState } from "./spotify";

export const IS_TAURI =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!IS_TAURI) return null;
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    console.error(`[cue] ${cmd} failed`, err);
    return null;
  }
}

export interface BootInfo {
  settings: Settings;
  /** Logical screen rect of the monitor the island lives on. */
  screen: { x: number; y: number; width: number; height: number; scale: number };
  version: string;
  hookPath: string;
  /** False where the OS has no global cursor (Wayland): see Island.followPageCursor. */
  cursorPoll: boolean;
}

export const Bridge = {
  boot: () => call<BootInfo>("boot"),
  /** The system's languages as the webview sees them, for Rust's own texts (i18n.rs). */
  setSystemLanguages: (languages: string[]) => call<void>("set_system_languages", { languages }),

  saveSettings: (settings: Settings) => call<void>("save_settings", { settings }),

  /** Shrink the window down to the invisible wake strip (hidden) or back to full. */
  setCollapsed: (collapsed: boolean) => call<void>("set_collapsed", { collapsed }),

  /** Size the overlay window to the island's current view (logical px). Keeps a
   *  resting notch from sitting in the full panel the whole time. Ignored by Rust
   *  while collapsed; the size is remembered and applied on the next reveal. */
  sizeWindow: (w: number, h: number, expanded: boolean) =>
    call<void>("size_window", { w, h, expanded }),

  /**
   * Pushes the island shape in window coordinates. Rust flips click-through from
   * its own cursor poll, so the flag is never a frame behind a click.
   */
  setIslandRect: (x: number, y: number, width: number, height: number) =>
    call<void>("set_island_rect", { x, y, width, height }),

  /** Give the window keyboard focus (chat field) and take it away again. */
  focusWindow: (focused: boolean) => call<void>("focus_window", { focused }),

  reposition: () => call<void>("reposition"),

  /** Slides the window along the top of the screen: [offset applied, display width]. */
  setNotchOffset: (offset: number) => call<[number, number]>("set_notch_offset", { offset }),

  /** Displays the island can be pinned to: `key` is what `settings.screen` stores. */
  listMonitors: () => call<{ key: string; label: string }[]>("list_monitors"),

  openUrl: (url: string) => call<void>("open_url", { url }),

  /** Which of these sounds have a file of the user's own in the sounds folder. */
  customSounds: (names: readonly string[]) => call<string[]>("custom_sounds", { names }),
  /** The user's file for one sound, as raw bytes. */
  customSound: (name: string) => call<ArrayBuffer>("custom_sound", { name }),
  revealSoundsFolder: () => call<void>("reveal_sounds_folder"),
  /** Tells the island to read the sounds folder again ("sounds-changed"). */
  reloadSounds: () => call<void>("reload_sounds"),

  /** "Open terminal" → opens the folder in VS Code when `code` is on PATH. */
  openInVSCode: (path: string | null) => call<boolean>("open_in_vscode", { path }),

  /**
   * "Open terminal": the window the session runs in when Rust found it
   * (Windows; Linux on X11 and KDE Plasma), else the folder in VS Code.
   */
  openSession: (sessionId: string | null, path: string | null) =>
    call<boolean>("open_session", { sessionId, path }),

  /** The Claude desktop app, for the Claude Desktop pill (Windows only). */
  openClaudeDesktop: () => call<boolean>("open_claude_desktop"),

  /** The diff card's ↗: an existing file, in VS Code; never launched by its type. */
  openFileInVSCode: (path: string) => call<boolean>("open_file_in_vscode", { path }),

  quit: () => call<void>("quit_app"),

  openSettingsWindow: () => call<void>("open_settings_window"),

  /** Writes to %LOCALAPPDATA%\Cue\cue.log, next to the Rust lines. */
  log: (message: string) => call<void>("log_line", { message }),

  // ── Claude Code hooks ─────────────────────────────────────────────────────
  hooksStatus: () => call<HookStatus>("hooks_status"),
  /** Pill ID → whether that agent's hooks reach Cue (read-only, Mac #183). */
  agentHooksStatus: () => call<Record<string, boolean>>("agent_hooks_status"),
  /** Diff to show before anything is written. `install: false` previews removal. */
  hooksPreview: (install: boolean) => callOrThrow<HookPreview>("hooks_preview", { install }),
  /**
   * Writes ~/.claude/settings.json — only ever after an explicit click, and only
   * when the file still matches the preview the user looked at.
   */
  hooksApply: (install: boolean, fingerprint: string) =>
    callOrThrow<string>("hooks_apply", { install, fingerprint }),

  // ── Other agents (Gemini CLI, Codex, Cursor…) ─────────────────────────────
  agentHooksList: () => call<AgentHookStatus[]>("agent_hooks_list"),
  /** Diff to show before anything is written. `install: false` previews removal. */
  agentHooksPreview: (agent: string, install: boolean) =>
    callOrThrow<AgentHookPlan>("agent_hooks_preview", { agent, install }),
  /**
   * Writes the agent's config — only ever after an explicit click, and only when
   * it still matches the preview the user looked at. Returns the backups taken.
   */
  agentHooksApply: (agent: string, install: boolean, fingerprint: string) =>
    callOrThrow<string>("agent_hooks_apply", { agent, install, fingerprint }),
  // ── Plan usage: the status line relay, installed apart from the hooks ──────
  /** Diff of the status line change. `install: false` previews taking the relay out. */
  statusLinePreview: (install: boolean) => callOrThrow<HookPreview>("status_line_preview", { install }),
  /** Same rules as hooksApply: an explicit click, and only for the diff that was shown. */
  statusLineApply: (install: boolean, fingerprint: string) =>
    callOrThrow<string>("status_line_apply", { install, fingerprint }),
  /**
   * Asks the Codex CLI (`codex app-server`) for its plan limits, as Codex's
   * /status does. The raw `account/rateLimits/read` result, or null when Codex
   * is missing, not signed in or slow (15 s).
   */
  codexPlanUsage: () => call<unknown>("codex_plan_usage"),

  approvalDecision: (requestId: string, decision: "allow" | "deny") =>
    call<void>("approval_decision", { requestId, decision }),
  /** "The card is up" — until this lands the relay only waits a moment. */
  approvalAck: (requestId: string) => call<void>("approval_ack", { requestId }),
  /** Answers a question Claude Code asked: question text → chosen label. */
  approvalAnswer: (requestId: string, answers: Record<string, string | string[]>) =>
    call<void>("approval_answer", { requestId, answers }),

  /** "Nobody can act on this" — Claude Code asks in the terminal right away. */
  approvalDecline: (requestId: string) => call<void>("approval_decline", { requestId }),

  // ── Chat, files, secrets ──────────────────────────────────────────────────
  /** One chat turn. The API key and any file bytes never leave Rust. */
  chatSend: (query: string, context: ChatContext | null) =>
    callOrThrow<{ text: string }>("chat_send", { query, context }),
  chatReset: () => call<void>("chat_reset"),
  /**
   * The models a provider offers, for the picker in the chat view. Rust asks
   * the provider only when it has a key (or a server address).
   */
  chatModels: (provider: string) => callOrThrow<ModelInfo[]>("chat_models", { provider }),
  /** Settings → Local models → Connect: does the server answer, and with which models? */
  /** The custom server's key, bound to the address it is entered for. */
  localSetKey: (url: string, key: string) => call<void>("local_set_key", { url, key }),

  localConnect: (provider: "ollama" | "lmstudio" | "custom", url: string) =>
    callOrThrow<LocalServer>("local_connect", { provider, url }),
  /** Copies a dropped file into the inbox. */
  ingestFile: (path: string) => callOrThrow<DroppedFile>("ingest_file", { path }),
  /** Only ever tells you whether a key exists — never its value. */
  secretPresent: (key: string) => call<boolean>("secret_present", { key }),
  secretSet: (key: string, value: string) => callOrThrow<void>("secret_set", { key, value }),
  secretClear: (key: string) => callOrThrow<void>("secret_clear", { key }),

  // ── Integrations ──────────────────────────────────────────────────────────
  refreshIntegration: (id: string) => call<void>("refresh_integration", { id }),
  /** The GitHub card is on screen: refetch that part if it is stale. */
  githubRefresh: (section: "pulse" | "activity") => call<void>("github_refresh", { section }),
  /** Opens the configured n8n instance in the browser. */
  openN8n: () => call<void>("open_n8n"),

  /** The release GitHub calls the latest, when it is newer than this build (updates.rs). */
  checkForUpdate: () => call<{ version: string; url: string } | null>("check_for_update"),

  /** Tray → Pause. Stops the integration pollers, not just the island. */
  setPaused: (paused: boolean) => call<void>("set_paused", { paused }),

  // ── Global shortcuts ──────────────────────────────────────────────────────
  /** How each global shortcut went when Rust last registered them. */
  shortcutsStatus: () => call<ShortcutsReport>("shortcuts_status"),
  /** Lets go of every global shortcut while Settings records a new one. */
  shortcutsSuspend: (suspended: boolean) => call<void>("shortcuts_suspend", { suspended }),

  // ── Weekly recap ──────────────────────────────────────────────────────────
  /** Turns and decisions from `since` (Unix seconds) on, plus the recap prefs. */
  recapHistory: (since: number) => call<RecapHistory>("recap_history", { since: Math.floor(since) }),
  recapPrefs: () => call<RecapPrefs>("recap_prefs"),
  recapSetEnabled: (enabled: boolean) => call<void>("recap_set_enabled", { enabled }),
  recapSetHideProjects: (hide: boolean) => call<void>("recap_set_hide_projects", { hide }),
  /** `week` is the Monday (YYYY-MM-DD) the recap opened on its own for. */
  recapMarkShown: (week: string) => call<void>("recap_mark_shown", { week }),
  recapClear: () => call<void>("recap_clear"),
  /** Writes the PNG (a data URL) into Pictures or Downloads; returns its path. */
  recapSavePng: (data: string, week: string) => callOrThrow<string>("recap_save_png", { data, week }),
  /** Opens the folder of the image saved last. */
  recapRevealSaved: () => call<void>("recap_reveal_saved"),

  // ── Music (src-tauri/src/spotify.rs: Windows media controls) ──
  /** Reads the player again (the card came on screen) and reports it. */
  spotifyRefresh: () => call<SpotifyState | null>("spotify_refresh"),
  /** True when Spotify took it. `value`: seconds for seek, 0/1 for shuffle and repeat, 0…100 for volume. */
  spotifyControl: (action: SpotifyAction, value?: number) =>
    call<boolean>("spotify_control", { action, value: value ?? null }),
  /** Brings Spotify forward or starts it; without it, its download page. */
  spotifyOpen: () => call<boolean>("spotify_open"),
  /** Whether there is a player to launch for this music pill (Settings). */
  /** iCloud Drive bridge and phone alerts (src-tauri/src/phone.rs). */
  phoneStatus: () => call<{ icloud: boolean; folder: string } | null>("phone_status"),
  phonePush: (title: string, body: string, urgent: boolean, force = false) =>
    call<boolean>("phone_push", { title, body, urgent, force }),
  /** `push`: a notification went out (ntfy). `icloud`: the text is in iCloud Drive for the iPhone Shortcut. */
  phoneSend: (text: string) => call<{ push: boolean; icloud: boolean }>("phone_send", { text }),
  /** Phone Link in front, where a call is answered or declined (notify.rs). */
  openPhoneLink: () => call<boolean>("open_phone_link"),
  /** Claude Code's `/usage` text: the plan's numbers, fetched on demand (claude_cli.rs). */
  claudeUsageText: () => call<string>("claude_usage_text"),
  /** Cue: a question to Claude with Cue's context, answered in a few spoken sentences. */
  voiceAsk: (question: string, context: string) => call<string>("voice_ask", { question, context }),
  /** Cue: listen for a command now, without the wake word. */
  voiceListenNow: () => call<boolean>("voice_listen_now"),
  /** Cue: the phrases the on-device recogniser listens for. */
  voiceSetPhrases: (phrases: string[]) => call<void>("voice_set_phrases", { phrases }),
  /** Cue talks through the ElevenLabs agent (true) or the phrase list (false). */
  voiceConverse: (on: boolean) => call<void>("voice_converse", { on }),
  /** The conversation is over: the wake word listener takes the mic back. */
  voiceConversationEnded: () => call<void>("voice_conversation_ended"),
  /** A one-time WebSocket URL for the user's ElevenLabs agent (eleven.rs). */
  elevenSignedUrl: (agentId: string | null) => callOrThrow<string>("eleven_signed_url", { agentId }),
  /** The agent's ask_hermes tool: one request to Hermes on this PC. */
  askHermes: (request: string) => callOrThrow<string>("ask_hermes", { request }),
  /** An installed app by name, from the Start menu (Store apps too); its name. */
  openApp: (name: string) => callOrThrow<string>("open_app", { name }),
  lockScreen: () => callOrThrow<void>("lock_screen"),
  /** Plays a song: the top YouTube result, or the song in Apple Music. What it found. */
  playSong: (query: string, apple: boolean, country: string) => callOrThrow<string>("play_song", { query, apple, country }),
  /** The ElevenLabs credits this month (eleven.rs); null without a key. */
  elevenUsage: () => call<{ used: number; limit: number; resets_at: number }>("eleven_usage"),
  /** Master volume (0…1), battery percent and charger, for the Home page. */
  systemStatus: () => call<{ volume: number | null; brightness: number | null; battery: number | null; charging: boolean | null }>("system_status"),
  setSystemVolume: (volume: number) => call<boolean>("set_system_volume", { volume }),
  setBrightness: (percent: number) => call<void>("set_brightness", { percent }),
  /** Draw a box on the screen, get the words in it. Throws "cancelled", "empty", "no-ocr", "busy" or "failed". */
  ocrSnip: () => callOrThrow<string>("ocr_snip"),
  /** The saved calendar link's contents, or null when there is no link. */
  calendarIcs: () => (IS_TAURI ? callOrThrow<string | null>("calendar_ics") : Promise.resolve(null)),
  /** Whether finished downloads are announced. */
  downloadsWatch: (on: boolean) => call<void>("downloads_watch", { on }),
  /** Opens a finished download by the id its event carried, or shows it in its folder. */
  downloadOpen: (id: number, reveal: boolean) => call<void>("download_open", { id, reveal }),
  /** Saves a file Cue made into Downloads and shows it there. Resolves to the name it got. */
  saveMadeFile: (name: string, bytes: Uint8Array) =>
    invoke<string>("save_made_file", bytes, { headers: { "x-file-name": encodeURIComponent(name) } }),
  /** Windows' snipping overlay. */
  screenSnip: () => call<void>("screen_snip"),
  /** Every app playing or paused on this PC, and showing one of them in the player. */
  mediaSessions: () => call<{ id: string; app: string; title: string; artist: string; playing: boolean; shown: boolean }[]>("media_sessions"),
  mediaSelect: (id: string) => call<void>("media_select", { id }),
  /** Synced lyrics (LRC) of a track from LRCLIB, or null. Only called while Lyrics are on. */
  lyrics: (title: string, artist: string, album: string, duration: number) =>
    call<string | null>("lyrics", { title, artist, album, duration }),
  /** What LyricGlow is showing (synced line, word timings, album colours), or null when it is not running. */
  lyricglowNow: () => call<GlowNow | null>("lyricglow_now"),
  /** Every line of the song LyricGlow has loaded, with word timings, or null (not running, or older than 1.4). */
  lyricglowLyrics: () => call<{ lyricsId: number; title?: string | null; artist?: string | null; lines: GlowLine[] } | null>("lyricglow_lyrics"),
  /** Brings the LyricGlow window to the front. */
  lyricglowOpen: () => call<boolean>("lyricglow_open"),
  /** Bytes received and sent since boot, over the real network adapters. */
  netTotals: () => call<{ down: number; up: number } | null>("net_totals"),
  /** A one-time code: pasteable, but not kept in the history nor sent to the phone. */
  clipboardCopySecret: (text: string) => call<boolean>("clipboard_copy_secret", { text }),
  /** Empties the clipboard if it still holds `text`. */
  clipboardClearIf: (text: string) => call<boolean>("clipboard_clear_if", { text }),
  /** Find my phone: an urgent push that rings through Do Not Disturb. */
  phoneRing: () => call<boolean>("phone_ring"),
  /** The Files page: what was dropped, newest first, and showing one in Explorer. */
  shelfList: () => call<DroppedFile[]>("shelf_list"),
  shelfOpen: (name: string) => call<void>("shelf_open", { name }),
  /** The last texts copied (kept in memory only), and copying one again. */
  clipboardHistory: () => call<{ id: number; text: string; at: number }[]>("clipboard_history"),
  clipboardCopy: (text: string) => call<boolean>("clipboard_copy", { text }),
  /** The volume keys' own step: up, down or mute, with the island's HUD. */
  volumeKey: (action: "up" | "down" | "mute") => call<boolean>("volume_key_action", { action }),
  /** Presses Phone Link's Accept (true) or Decline / End call (false) button (callctl.rs). */
  callAction: (answer: boolean) => call<boolean>("call_action", { answer }),
  spotifyInstalled: (pill?: string) => call<boolean>("spotify_installed", { pill: pill ?? null }),
};

export type SpotifyAction = "playPause" | "next" | "previous" | "seek" | "shuffle" | "repeat" | "volume";

export type ShortcutStatus =
  | "active" | "off" | "inUse" | "duplicate" | "invalid"
  | "typesCharacter" | "unsupported" | "notPorted"
  /** Wayland: handed to the desktop's portal, no answer yet / left out by it. */
  | "pending" | "refused";

export interface ShortcutsReport {
  /** `trigger`: on Wayland, the keys the desktop says run it, in its words. */
  actions: { id: string; status: ShortcutStatus; typed?: string; trigger?: string }[];
  /** "wayland" or "no-display" when no key grab can be made. */
  blocked: string | null;
  /** `<executable> --shortcut`: append an action id for a desktop shortcut. */
  command: string;
  /** Wayland: the shortcuts went to the desktop's GlobalShortcuts portal. */
  portal?: "pending" | "active" | null;
}

export interface IntegrationUpdate {
  id: string;
  data: Record<string, unknown>;
  error: string | null;
  event: { success: boolean; label: string; detail: string | null } | null;
}

export type ChatContext =
  | { kind: "file"; name: string; path: string }
  | { kind: "window"; appName: string; title: string; url?: string };

export interface ModelInfo {
  id: string;
  label: string;
}

export interface LocalServer {
  /** The address as it is stored. */
  url: string;
  models: string[];
  /** The address is this machine. */
  loopback: boolean;
}

export interface DroppedFile {
  name: string;
  path: string;
  size: number;
}

export interface HookStatus {
  installed: boolean;
  /** Cue's status line relay (plan usage) is the status line in settings.json. */
  planRelayInstalled: boolean;
  settingsPath: string;
  hookPath: string;
  hookReady: boolean;
}

/** One agent other than Claude Code, as agents.rs reports it. */
export interface AgentHookStatus {
  /** The `--agent` name; its pill is `agent_<id>`. */
  id: string;
  name: string;
  installed: boolean;
  /** The file (or files, one per line) Cue writes. */
  path: string;
  hookReady: boolean;
  /** The island can allow or deny this agent's permission requests. */
  approvals: boolean;
  /** What to do once it is written. */
  note: string;
}

export interface AgentHookPlan {
  diff: string;
  /** Where each existing file is copied first, one per line; "" when none. */
  backup: string;
  path: string;
  fingerprint: string;
}

export interface HookPreview {
  diff: string;
  backup: string;
  settingsPath: string;
  /** Hand back to hooksApply so only the reviewed diff is ever written. */
  fingerprint: string;
}

/** Same as `call`, but surfaces the error so the UI can show what went wrong. */
async function callOrThrow<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!IS_TAURI) throw new Error("not running inside Cue");
  return invoke<T>(cmd, args);
}

export type BridgeEvent =
  | { name: "cursor"; payload: { x: number; y: number } }
  | { name: "tray"; payload: string }
  | { name: "hook"; payload: Record<string, unknown> }
  | { name: "screen-changed"; payload: null };

export interface DragDropPayload {
  type: "enter" | "over" | "drop" | "leave";
  paths?: string[];
}

interface WebView2Bridge {
  postMessageWithAdditionalObjects(message: unknown, objects: ArrayLike<unknown>): void;
}

/**
 * Files dragged onto the island. Only reaches us when the window takes the mouse.
 *
 * On Windows WebView2 takes the drop itself, as in Edge — Tauri's drop handling
 * never sees drags from the classic Explorer folder view (see
 * src-tauri/src/webview_drop.rs). Enter/over/leave come straight from the page;
 * the drop hands the File objects to Rust, which answers with their real paths
 * as a `file-drag` event. Elsewhere (Linux) Tauri's own drag events still do it.
 */
export async function onDragDrop(handler: (e: DragDropPayload) => void) {
  if (!IS_TAURI) return () => {};
  const webview = (window as unknown as { chrome?: { webview?: WebView2Bridge } }).chrome?.webview;
  if (!webview) {
    return getCurrentWebview().onDragDropEvent((event) => {
      handler(event.payload as DragDropPayload);
    });
  }
  const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
  // dragenter/dragleave fire for every element crossed; only the outermost pair counts.
  let depth = 0;

  const onEnter = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (depth++ === 0) handler({ type: "enter" });
  };
  const onOver = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    // Without this WebView2 refuses the drop — or navigates to the file.
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    handler({ type: "over" });
  };
  const onLeave = (e: DragEvent) => {
    if (!hasFiles(e) || depth === 0) return;
    if (--depth === 0) handler({ type: "leave" });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    depth = 0;
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) {
      handler({ type: "drop", paths: [] });
      return;
    }
    webview.postMessageWithAdditionalObjects("cue-file-drop", files);
  };

  window.addEventListener("dragenter", onEnter);
  window.addEventListener("dragover", onOver);
  window.addEventListener("dragleave", onLeave);
  window.addEventListener("drop", onDrop);
  const unlisten = await listen<DragDropPayload>("file-drag", (e) => handler(e.payload));
  return () => {
    window.removeEventListener("dragenter", onEnter);
    window.removeEventListener("dragover", onOver);
    window.removeEventListener("dragleave", onLeave);
    window.removeEventListener("drop", onDrop);
    unlisten();
  };
}

export async function onEvent<T>(name: string, handler: (payload: T) => void) {
  if (!IS_TAURI) return () => {};
  return listen<T>(name, (e) => handler(e.payload));
}
