# Cue — manual test checklist

For the CEO (and anyone on the team) to run by hand against a fresh install
before shipping a build. Covers the things that only break on a real machine:
display scaling, the transparent click-through overlay, the tray, Esc, Cinema,
voice and Claude Code approvals.

- **Build under test:** Cue `2.0.0` — note the installer filename + sha256 here when you run it.
- **Machine:** note GPU (iGPU vs dGPU), refresh rate, and the main display's scaling.
- **Profile:** a clean install (or a throwaway Windows user) catches first-run bugs the dev profile hides.

Mark each line ✅ pass / ❌ fail / — skipped. A ❌ needs a one-line repro.

---

## 0. Install & first launch
- [ ] Installer runs, no SmartScreen hard-block beyond the usual unsigned warning.
- [ ] Cue starts, the compact island appears top-centre of the primary display.
- [ ] Tray icon is present (see §4).
- [ ] No error toast on first paint; `Copy log for a bug report` (tray) is clean of panics.

## 1. Display scaling — DPI 100 / 125 / 150
Change in **Settings → System → Display → Scale**, then sign out/in so every
process picks it up (WebView2 caches the old DPI otherwise). Re-check at each of
**100%, 125%, 150%**:
- [ ] Island sits flush to the top edge, horizontally centred, correct width.
- [ ] Text is crisp (not blurry-upscaled) and nothing is clipped.
- [ ] Expand/collapse geometry is correct — no gap, no overshoot past the screen edge.
- [ ] Multi-monitor: move the primary display; island follows the screen set in Settings, and stays sharp when dragged between monitors of different scale.

> Watch out: 125% is the CEO's daily setting and the one most likely to be off by a half-pixel. Test it last and look hardest there.

## 2. Drag & drop (the Shelf)
- [ ] Drag a file from the **desktop** onto the island → it lands in the shelf/Files, real path resolved.
- [ ] Drag several files at once → all captured.
- [ ] Known Windows limitation: a drag from the **classic Explorer folder view** may not register (WebView2 eats the drop). Confirm it still works from the desktop and from Explorer's modern view; note if the classic-view case is still broken.
- [ ] Drag-enter shows the drop affordance; drag-leave clears it.

## 3. Click-through (the transparent overlay)
- [ ] With the island compact/idle, click *through* the empty area around it → the app/window behind receives the click.
- [ ] Hover/click *on* the island → it takes the mouse (opens, buttons work).
- [ ] After an expand/collapse, click-through is still correct around the new shape (it's re-applied on resize — verify it didn't get stuck "solid").
- [ ] The invisible wake strip at the very top still opens the island on hover if that's enabled.

## 4. System tray
Right-click the tray icon — six items in order:
- [ ] **Open Cue** → opens the island.
- [ ] **Weekly recap** → opens the recap.
- [ ] **Settings…** → opens the Settings window.
- [ ] **Pause** → pauses Cue (island stops reacting to hooks); toggles back.
- [ ] **Copy log for a bug report** → log on the clipboard, no personal paths leaked beyond the app dir.
- [ ] **Quit** → process exits cleanly, tray icon disappears, no orphaned `cue.exe`.
- [ ] Labels follow the interface language if you change it in Settings.

## 5. Esc key
- [ ] Esc with a waiting card open → folds the card (doesn't close the whole island).
- [ ] Esc on the open notch with no card → closes it (unless pinned/always-visible).
- [ ] Esc while typing in the chat input → closes per the same rule, and doesn't leave focus trapped.
- [ ] Esc does nothing disruptive when the island is already hidden.

## 6. Cinema (lyrics)
Play a track with synced lyrics (Spotify or a player Cue reads):
- [ ] Cinema view shows the lyric ladder (past / now / next) with the locked type sizes.
- [ ] The active line scales up smoothly; karaoke fill tracks the timing, no jumpy jumps.
- [ ] The static glow sits behind the active word (no per-frame flicker).
- [ ] Pause → the line holds; resume → it re-syncs.
- [ ] Reduced-motion (Settings → motion = reduced, or Windows "show animations" off) → no scale/wave animation, text still readable.

## 7. Voice
Settings → Voice on, wake word set:
- [ ] Wake word opens the listening state (peek sound, "Listening…").
- [ ] "pause the music" / "next" / "volume 40" / "what time is it" each do the right thing.
- [ ] "start a focus for 25 minutes" → focus starts, notifications held.
- [ ] A question Cue can't parse → goes to Claude ("ask") and answers in the island (and out loud if Speak answers is on).
- [ ] "cancel" / "never mind" → closes the listening state, does nothing.
- [ ] **Decline by voice works; approve by voice must NOT.** Say "deny" to a pending approval → it declines. Say "approve"/"allow" → Cue refuses and tells you to click Allow. (This is a hard safety rule — see §8.)

## 8. Claude Code approvals
With the hook installed and an agent running:
- [ ] A permission request appears in the island with Allow / Deny.
- [ ] **Allow** must require a real click — never a voice command, never auto-approve.
- [ ] **Deny** works by click, and by voice ("deny").
- [ ] Answering one request clears it; a second request queues/shows correctly.
- [ ] Nothing about the request (command text, paths) is logged to disk or sent anywhere.

## 9. Sounds (don't regress these)
- [ ] Each cue has its sound: peek (listen), blip (music), pop (toggle), finish (timer).
- [ ] Settings → sound off silences them; volume slider scales them.

---

### Reporting
For any ❌: build sha256, DPI, GPU, one-line repro, and the output of tray →
*Copy log for a bug report*. Drop it to the Dev1/Manager thread.
