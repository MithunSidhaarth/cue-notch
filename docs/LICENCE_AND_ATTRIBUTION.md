# Licence and attribution

Status as of the Phase 0 audit (2026-10-13). Not legal advice; ask a lawyer
before a commercial release.

## The starting repository

`MithunSidhaarth/coucou-windows-plus-learning` is a fork of
[Louis-CFM/coucou](https://github.com/Louis-CFM/coucou).

| What | Licence | May we use it in PROJECT_NAME? |
|---|---|---|
| Source code (Swift, Rust, TypeScript, scripts) | MIT, © 2026 Louis Raillé (`LICENSE`) | **Yes**, provided the MIT copyright and permission notice ship with the product (About screen + `LICENSE` file) |
| Names "Coucou", "Mochi" | All rights reserved (`LICENSE-ASSETS.md`) | **No.** Every user-visible string, window title, tray tooltip, product name, identifier (`fr.louisraille.coucou`), log path (`%LOCALAPPDATA%\Coucou`), credential-store service name and env var (`COUCOU_*`) must change |
| Mochi character — design, look, expressions, animations | All rights reserved | **No.** `windows/src/mochi/*` (engine, outfits, wardrobe, greeting, minibots) *code* is MIT, but it draws Mochi; running it ships Mochi. Treat as replace-not-reskin |
| App icon, tray icon | All rights reserved | **No.** `windows/src-tauri/icons/*` and `scripts/gen-icons.mjs` output draw Mochi |
| Sounds (`NotchBuddy/Resources/sounds/`) | All rights reserved | **No.** The Windows build pulls them in through `SOUNDS_DIR` in `vite.config.ts` |
| Images, GIFs, videos (`docs/media/`, `design/`, `windows/screenshots/`) | All rights reserved | **No** |
| Translations (`src/i18n/strings.json`, from the Mac `Localizable.xcstrings`) | MIT as code, but full of "Mochi"/"Coucou" | Reusable after the names are replaced |

### Who wrote what

`git shortlog` on `main`: Claude 129, Louis 82 + 55, **Mithun Sidhaarth AM 30**,
others ≤ 9. Your 30 commits (2026-10-10 → 10-12) are the Windows voice layer
("Maki"), ElevenLabs/Hermes bridge, Phone Link calls and notifications, focus /
to-do / inbox, plan-usage alerts and iCloud/ntfy phone bridge. You hold
copyright in those changes; the files they live in are still MIT-derived, which
is fine — MIT only requires keeping the notice.

**"Maki"** is your name, not Louis's — but it was introduced *as Mochi* ("Mochi
is Maki", commit 740d5c9) and draws with Mochi's engine. Pick a fresh name.

### Personal data in the repo

- `windows/src-tauri/src/eleven.rs` hard-codes
  `DEFAULT_AGENT = "agent_8401m4q6khr6f6xsz32805aq1fve"` — an agent on a
  specific person's ElevenLabs account. Must become a required setting, not a
  default, before anyone else runs the build.

## External projects

See `COMPETITIVE_ANALYSIS.md` for the per-project decision. Summary:

- **May reuse with notice (MIT):** Venu, PILLAR, nazimferragh's island, Lumen,
  WinIsland, Smart Notch, WinDynamicIsland, ip-as-logo-skill. Nothing has been
  copied yet.
- **Concepts only:** WinNotch (licence unclear).
- **Never copy:** HeyyCzer/windows-dynamic-island (GPL-3.0),
  exuupery/island and molian313/dynamic-island (no licence = all rights
  reserved).

## Borrowed code ledger

| File in PROJECT_NAME | Source | Licence | Notice kept where |
|---|---|---|---|
| (everything inherited from Coucou) | Louis-CFM/coucou | MIT | `LICENSE` |

Add a row for every file or substantial snippet copied from elsewhere.

## Original assets

None yet. The new mascot, icon, sounds and name will be listed here with their
author and licence when they exist.
