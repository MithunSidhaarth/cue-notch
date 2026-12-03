# Handoff: building Cue (as of 2026-10-13)

## Decisions (from the user)
- Product: **Cue**, a general-purpose Windows notch companion (not Claude-only).
- Pet: **Tock only**: the amber capsule creature. Engine: `src/avatar/tock.ts`. Spec and context reactions: `design/mascots.html` (Tock card). The user wants Tock to keep getting better.
- UI target: `design/cue.html`. The compact notch opens on hover into a widget page with **Home, Media, Files, Phone, Agents** pages and a detailed **Settings** (14 sections, same depth as Coucou's settings). The user approved this design.
- Voice: ElevenLabs conversational agent (`src/voice/eleven.ts`, `src-tauri/src/eleven.rs`; the agent id is a setting, Settings → Voice, with no built-in default), with the `ask_hermes` client tool handing big jobs to Hermes.
- Keep: agent hooks / approvals, Phone Link calls & messages, iCloud/ntfy phone bridge, media (SMTC), focus, to-do, clipboard.
- Licence: **remove every Mochi asset** before going public. Code is MIT (credit Coucou); the Mochi character, names, icons, sounds and media are not ours (`docs/LICENCE_AND_ATTRIBUTION.md`).
- The user wants to see a local prototype before anything is pushed.

## Build plan (in order; keep tests and `tsc` green, commit each step)
1. **Wire Tock in, delete Mochi.**
   - `src/island/island.ts`: replace `GlyphEngine` / `Greeting` / `minibots` / `hexToRGB` imports with `TockEngine`, `Hello`, `createMiniBot`… from `src/avatar/tock.ts`.
   - Same for `src/views/views.ts`, `src/views/spotify.ts`, `src/recap/share.ts`, `src/core/state.ts` (types `EyeShape`, outfits become plain strings).
   - Delete `src/mochi/`, `src/avatar/glyph.ts`, `src/desktop/`, `mochi.html`, `src/views/wardrobe.ts`, `src/island/desktop.ts` and their tests. Remove the desktop pet from Rust: `src-tauri/src/desktop.rs`, its 10 commands and `desktop::setup` in `lib.rs`, the `mochi` window in `capabilities/default.json` and `vite.config.ts`, and the `desktopToggle` / `wardrobeToggle` shortcuts.
   - `src/upload/canvas.ts` `drawCue()` still draws Mochi turning into a box: redraw it with Tock.
2. **Icons and sounds.** `scripts/gen-icons.mjs` draws Mochi: draw Tock, run `npm run icons`. Remove the `SOUNDS_DIR` plugin in `vite.config.ts` (it points at Coucou's sounds); synthesise Cue's own short sounds in `src/core/sound.ts` with WebAudio.
3. **New island UI.** Port `design/cue.html` into the island: `buildHeader` / `buildViews` in `src/views/views.ts` are the seam (`ViewHost` / `ViewActions`), `src/core/layout.ts` sizes. Wire tiles to the existing State/Bridge (Spotify/SMTC, Focus/Todos/Inbox in `core/extras.ts`, hooks/approvals, phone, voice).
4. **Settings window.** Rebuild `settings.html` / `src/settings/*` in the new design, keeping every existing setting and Bridge call.

## Environment notes
- Windows app (Tauri 2). Rust: `cargo build --release -p cue-hook` before `cargo test`.
- Frontend: `npm test` (367 passing), `npx tsc --noEmit`.
- `npm run dev` serves the UI in a browser; `dev/live-preview.html` shows the island.

## New requirements (user, 2026-10-13)
- **Every choice Claude asks for appears in the notch.** Claude Code's `AskUserQuestion` (options, multi-select, "Other") and every permission prompt open a card in the notch: pick with a click or with the number keys. This already flows through the hook relay (`island/hooks.ts`, `question` view); restyle it to the new design and make sure no prompt is missed. Answering in the terminal clears the card.
- **Every build update pops in the notch.** Each agent step (tool call, file edit with +N −M, test/build result, finish, error) shows as a short pop: the capsule swells, the line slides in, Tock reacts (works, cheers on pass, winces on fail), then it settles back. Group bursts so it never spams, and keep a scrollable timeline in the Agents page. Respect Reduce motion.

## Wow features (user picked 1, 2, 4, 5, 7, 8, 9 on 2026-10-13)
Build after steps 1-3. One feature per commit, each with a test.
1. **Day recap by Tock.** Evening card: what agents shipped, focus time, songs, approvals; share as an image. Extend `src-tauri/src/recap.rs` (daily window beside the weekly one) and `src/recap/share.ts` (draw Tock).
2. **Circle to ask.** Hold a shortcut, drag a region; only that region is captured (new transparent overlay window + GDI/Graphics Capture of the rect) and sent to the chosen provider with the question. Shown as "Sent: 1 screenshot region" in the notch. Never captures without the gesture.
4. **Hermes progress + call-back.** Live progress bar from `hermes-progress` events; when Hermes finishes, Tock speaks the answer through the ElevenLabs agent if you're at the PC, else a phone alert (ntfy). A real phone *call* needs an ElevenLabs/Twilio phone number; offer it as an optional setting.
5. **Smart presence.** Detect away/back with `GetLastInputInfo`; on return, a one-glance summary: messages, approvals waiting, builds passed or failed, Hermes results.
7. **Live captions.** Captions for whatever the PC is playing: WASAPI loopback capture → local Whisper (the STT decision) in chunks, shown in an expandable caption strip. Off by default; nothing stored.
8. **Drop to do.** Drag a file, link or text onto Tock → "Summarise · Send to phone · Ask Claude · Add to shelf". Reuses the drop pipeline (`webview_drop.rs`, `views/upload.ts`).
9. **Clipboard magic.** Detectors on the clipboard history for tracking numbers, addresses, OTPs (never stored), code, URLs, dates, which offer one-click actions (track, maps, explain code, add event).
