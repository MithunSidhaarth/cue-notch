# Cue 2.0.1

This update is about speed and polish. The engine and features are the same as
Cue 2.0 — it just runs lighter and moves better. If you're coming from an older
build, you also get everything in Cue 2.0 (see below).

## Faster and lighter
- **The resting notch no longer keeps a CPU core busy.** On integrated graphics,
  an idle, visible notch dropped from roughly a third of a CPU core to about a
  twentieth. That's a real battery and heat win on laptops.
- Tock's idle breathing now coasts at 30 fps instead of your display's full
  refresh rate.
- Stopped writing a log line for every background event.
- The display fonts warm up at startup, so the first frame doesn't flash.

## Smoother
- **Open/close rebuilt to one motion spec** — the glass and its contents move
  together, no stutter.
- **Cinema (lyrics)** rebuilt to the locked design: the active line scales up
  smoothly, a steady glow sits behind it (no flicker), and the wave is lighter.
- The island's drop shadow is now a GPU-cheap two-layer shadow that tracks the
  rounded corners — same depth, far less work while it animates.

## Fixes
- **Escape** reliably closes the notch from any view now, and a stale Escape
  press can no longer close it the instant it opens.
- The overlay window is sized to the current view (and stays large between opens,
  shrinking only when idle) — fixes clipping and stray edges.

## Good to know
- **The installer is not code-signed yet.** Windows SmartScreen will warn about
  an unknown publisher — click **More info → Run anyway**. Signing is planned.
- **The voice assistant is off by default and opt-in.** When you turn it on
  (Settings → Voice): the wake word is detected on your PC, but the command after
  it goes to **Microsoft's online speech recognition**, and if you enable the
  ElevenLabs agent your audio goes to **ElevenLabs** — both are cloud services,
  billed to your own accounts. Cue records and stores nothing. It can *decline* a
  Claude Code permission by voice but can **never approve one** — that always
  needs a click.

**Full changelog:** https://github.com/MithunSidhaarth/cue-notch/compare/v2.0.0...v2.0.1
