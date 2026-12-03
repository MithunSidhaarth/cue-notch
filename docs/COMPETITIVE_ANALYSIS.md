# Competitive analysis

Researched 2026-10-13 from each project's README and GitHub metadata (`gh api`).
Source code was not read line by line; implementation notes come from what the
README states about its own stack. A claim in a README is a lead, not proof.

Licence decides what we may do with each project:

- **Concept** — learn from the idea; implement it ourselves from scratch.
- **Reuse with notice** — MIT code may be copied with its copyright notice kept
  (record it in `LICENCE_AND_ATTRIBUTION.md`).
- **Exclude** — nothing copied, not even snippets.

| Project | Stack | Licence | What it does well | Weakness / risk | Decision |
|---|---|---|---|---|---|
| [Venu](https://github.com/imnakul/venu---Dynamic-Notch-for-Windows) | Rust | MIT | Restraint: compact glass notch; wallpaper-aware colours; edge marquee for reminders; Claude/Codex/Antigravity usage; no telemetry | Many surface finishes (glass, acrylic, blur…) is choice overload | Concept: adaptive colour from wallpaper/album art; usage glance. Reuse only if a specific MIT file is clearly better than ours |
| [Windows Dynamic Island (HeyyCzer)](https://github.com/HeyyCzer/windows-dynamic-island) | Rust (Tauri) | **GPL-3.0** | Screen-wide OCR find (Ctrl+Alt+F); Claude via the user's Claude Code login (no key); screenshot of the previous window as chat context; hides in fullscreen; pinned modules + launcher | Two visual styles and many modules: breadth over depth | **Exclude code** (GPL is incompatible with shipping MIT/closed). Concepts: "attach the window you were in", OCR over an approved capture, fullscreen auto-hide |
| [PILLAR](https://github.com/warpirate/pillar-dynamic-island-for-windows) | Tauri 2 + React + Rust | MIT | Hover to peek, click to expand; SMTC media with album-art tint; per-app volume; "private" AI assistant; ~3 MB | Kitchen sink (stats, mixer, brightness, agenda, notes) | Concept: album-art tint; per-app volume is low priority |
| [Native Dynamic Island (nazimferragh)](https://github.com/nazimferragh/windows-dynamic-island) | C# | MIT | Per-monitor notch sized per DPI; reserves a top band like the taskbar so maximised apps sit below; mic-in-use indicator with mute; "black hole" window shelf | Reserving screen space is invasive; window snapping duplicates Windows | Concept: per-monitor DPI sizing, **mic/camera in-use indicator** (important for a voice product's trust). Skip space reservation and snapping |
| [Lumen](https://github.com/Risuleia/Lumen) | Rust + Slint | MIT | Event-driven services; mic/camera indicators; 24-band FFT visualiser; fullscreen detection; click-through when idle | Slint is a second UI framework for us | Concept: real FFT visualiser fed by real audio, fullscreen hide. Its Rust service code may be reusable with notice — check per file |
| [WinNotch](https://github.com/N3uralCreativity/WinNotch) | WPF / .NET 8 | NOASSERTION (unclear) | Plugin types (UI, service, animation, configurable); dock to any edge/monitor | Plugin DLLs from an online library = supply-chain risk | Concept only (licence unclear). We do not need a plugin runtime yet (YAGNI) |
| [WinIsland](https://github.com/zHeuzy2/WinIsland) | C#, SkiaSharp + raw Win32 layered window | MIT | Custom GPU rendering, no UI framework; progress line on the collapsed pill; double-click to pin | C# — no code transfer to our stack | Concept: thin progress edge on the compact pill; explicit pin |
| [Island (exuupery)](https://github.com/exuupery/island) | — | **None (all rights reserved)** | Best interaction ideas in the set: **never steals keyboard focus** (clipboard click pastes at the caret); ferrofluid pill whose edge reaches for the cursor, spikes to music, drops a bead on success, sags when idle; 25 characters that react to AI thinking | Commercial (Pro upgrade); no source licence | **Exclude code and assets.** Concepts: no-focus-steal as a hard rule; the pill itself expressing state physically |
| [Smart Notch](https://github.com/Avenger11764/Dynamic_island) | JavaScript (Electron-like) | MIT | Published CPU numbers (idle 3% → 1%, music 10% → <3%); moved polling to Windows events | Many background effects (Synthwave, Fireflies…) | Concept: **publish measured CPU** like they do; event-driven not polled |
| [WinDynamicIsland](https://github.com/uponatime2019/WinDynamicIsland) | WinUI 3 + .NET 8 | MIT | Clipboard shelf with type detection (text/link/code/file); DPI handling | Dashboard-of-everything | Concept: typed clipboard entries |
| [Liquid glass (molian313)](https://github.com/molian313/dynamic-island) | Tauri 2 + WebGL2 GLSL | **None** | Real refraction, dispersion, Fresnel, with a "classic" fallback for weak GPUs | Uses **GDI BitBlt of the desktop** as the refraction source: continuous screen capture, costly and a privacy smell | **Exclude code.** Concept: fake refraction from a static/blurred wallpaper sample instead of live capture; always ship the flat fallback |
| [ip-as-logo-skill](https://github.com/s1dashu/ip-as-logo-skill) | Agent skill (one SKILL.md) | MIT | Disciplined mascot brief: 4–7 bold shapes, 3 colours, three directions → user picks → six candidates | Raster only (needs a top-tier image model), explicitly never SVG; defaults to familiar animals | Use for the **brand mark / app icon**. The in-notch animated character stays procedural vector, redrawn from the chosen concept |

Not researched yet (no public repo found by name in this pass; revisit in
Phase 5 if needed): Dynamic Edge, AWNA, Notchify, L4 Windows NotchBar,
Aixiasang Dynamic Island, pi-island.

## What the field converges on (table stakes)

SMTC media with artwork and controls, top-centre pill, hover peek / click
expand, tray icon, fullscreen hide, notifications, a focus timer. Every project
has these; none of them differentiate.

## Where nobody is good — our opening

1. **Voice is absent or bolted on.** No project here has a real voice pipeline
   (push-to-talk → streaming transcript → streaming answer → interruptible
   speech). Island has dictation with a meter; the rest have none.
2. **AI is a chat box.** HeyyCzer and PILLAR have chat; none has typed tools
   with risk levels, approvals and undo.
3. **Agent cockpit.** Venu and HeyyCzer show Claude Code status; our existing
   hook relay (`windows/hook/`) already does approvals for 10+ agents with a
   careful config-file writer. That is the deepest existing asset in this space.
4. **Character with honest state.** Island's characters react to "AI thinking";
   none ties the character to a real state machine with a reduced-motion path.
5. **Measured performance.** Only Smart Notch publishes numbers.

## Interaction rules adopted from the research

- Never take keyboard focus on hover (Island). Focus only on explicit action.
- Mic in use must be visible independently of the mascot (nazimferragh, Lumen).
- Hide in fullscreen apps by default (HeyyCzer, Lumen). *Our current build does
  not do this on Windows.*
- Visualiser shows real audio levels or nothing (Lumen).
- Expensive glass is optional, with a flat fallback (molian313).
