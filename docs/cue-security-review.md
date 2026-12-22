# cue-notch — security review

**Written for:** the CEO and Dev 1 (who applies fixes on his perf branch — this
review changes **no code**). Read-only audit of the current `main`, Windows build.
Date: 2026-12-22.

**How this was done:** a first-pass sweep plus independent re-reading of the
load-bearing code (the approval pipe, the voice→agent path, the Tauri CSP and
capabilities, and CI) against the files cited. Nothing here was taken on trust —
every finding below was read in the source. No build or run.

**Bottom line:** this is a security-conscious codebase. Secrets, config edits,
command spawning and network calls are already handled carefully. **No Critical or
High issues.** One Medium worth acting on (the voice assistant can run local
commands), three Lows (defense-in-depth), and a strong set of things done right
that should **not** regress.

Counts: Critical 0 · High 0 · **Medium 1 · Low 3** · plus positives + verify list.

---

## The approval hook — trust model (read this first)

This is the crown jewel: the hook that lets a coding agent (Claude Code) ask the
user to approve an action.

- **Transport:** a **Windows named pipe** `\\.\pipe\cue-<user-SID>` (falls back to
  `%USERNAME%` if the SID can't be read). It is **not** a TCP port and **not** a
  web-reachable socket — so **a web page or a `localhost` fetch cannot reach it.**
  The agent's `cue-hook.exe` is the client; the Tauri app (`src-tauri/src/pipe.rs::start`)
  is the server.
- **Authentication:** there is **no token or signature.** Trust rests on the OS:
  the SID in the pipe name + Windows' default pipe DACL (same OS user = trusted).
  The check is **one-directional** — the *client* verifies the *server* is the same
  user (`hook/src/win.rs::pipe_server_is_same_user`), but the *server* does **not**
  check the client (`pipe.rs::handle`, verified: no peer check).
- **Can an approval be forged?** **No, not in a way a real agent honours.** The
  decision is written back **only on the same pipe connection that submitted the
  request** (`pipe.rs:188-191`, verified). Claude Code only ever reads its *own*
  `cue-hook`'s stdout, so a malicious local process can't inject an `allow` into
  another session — it would only get the answer echoed back to itself.

That last point is why the Lows below are defense-in-depth, not breaches.

---

## Findings

### [MEDIUM] Voice assistant runs a local agent with terminal + computer-use, no confirmation
**Where:** `src-tauri/src/eleven.rs:218-267` (`ask_hermes`); toolset at `:226`
(`-t terminal,file,web,memory,computer_use`); working dir set to `%USERPROFILE%`
at `:227-229`. Reached from the mic: ElevenLabs cloud conversation →
client tool `ask_hermes` (`src/voice/eleven.ts:212`) → `src/core/bridge.ts:233` →
Rust command registered at `src-tauri/src/lib.rs:790`. **Verified end to end.**

**Risk:** once Voice is set up (ElevenLabs key + agent id), the cloud agent's
tool-call text flows straight into a local Hermes agent that can run **terminal
commands, edit files, browse the web, and use computer-use** — with **no
per-action confirmation** and a 300 s budget, running as the user from their home
folder. Two ways this bites:
- **Excessive agency:** speech near the mic (or a misheard phrase) can trigger real
  local command/file execution.
- **Indirect prompt injection:** because Hermes has a `web` tool, a page it fetches
  can contain instructions that steer it into terminal/file actions.

**Bounded by (real mitigations already present):** the feature is opt-in and off
until keys are set; a wake word is required; `request` is capped at 4000 chars; and
args are passed as **separate argv entries, not a shell string** (so no classic
shell injection). This is about *what the agent is allowed to do once invoked*, not
a parsing bug.

**Fix (pick one, in order of preference):**
1. Drop `computer_use` and `terminal` from the voice toolset by default; require an
   explicit per-session opt-in to enable them.
2. Or route destructive Hermes tool calls through the **same island approval card**
   the coding-agent hook already uses — you already have that UI; reuse it.
Treat the ElevenLabs agent's tool arguments as untrusted input either way.

**Why (for the team):** a voice command that can run shell commands with no "are
you sure?" is the highest-leverage thing in the app. Gate it like you gate the
coding agent.

---

### [LOW] The approval-pipe server doesn't check who connected
**Where:** `src-tauri/src/pipe.rs:128-193` (`handle`) — verified: no client-SID
check, unlike the client-side check it mirrors in `hook/src/win.rs:68-82`.

**Risk:** any process that can open the pipe can POST hook events, which are
emitted to the island webview (`pipe.rs:167`, `:181`): **fake** status-line text,
notifications, and permission cards (to socially engineer the user), and — since
only one card shows at a time — it can **occupy or flood the card slot** so a
*real* agent prompt gets declined and falls back to the terminal (a nuisance DoS).
It **cannot** forge an honoured approval (see trust model).

**Bounded by:** the realistic attacker is a **same-user** process, which already
has the user's privileges; Windows' default named-pipe DACL blocks other non-admin
users, and integrity levels block low-integrity same-user processes from writing.
So this is hardening, not escalation.

**Fix:** make the check symmetric — in `handle`, call `GetNamedPipeClientProcessId`
(already wrapped as `platform::pipe_client_pid`, and `Relay::client_pid` already
exists at `pipe.rs:121-124`) and drop the connection if the client's token SID ≠
ours; and/or create the pipe with an explicit DACL granting only the current user.

---

### [LOW] Installer isn't code-signed, and WebView2 SmartScreen is turned off
**Where:** `.github/workflows/ci.yml` (no signing step; only build-provenance
attestation on tags, lines 37-45); `src-tauri/tauri.conf.json:38`
(`additionalBrowserArgs: --disable-features=…msSmartScreenProtection`) and the same
flag in `src-tauri/src/lib.rs`. **Verified.**

**Risk:** the published `Cue-Windows-*-setup.exe` has no Authenticode signature, so
users see SmartScreen "unknown publisher" and can't verify authenticity (the
provenance attestation exists but isn't user-facing). Separately, disabling
`msSmartScreenProtection` removes URL-reputation protection for in-webview
navigation.

**Bounded by:** the production **CSP is strict** (verified below), so in-webview
navigation is already limited to `'self'` + a few allowlisted hosts.

**Fix:** add Authenticode signing of the installer (and ideally `cue.exe` /
`cue-hook.exe`) in CI. Remove `msSmartScreenProtection` from `additionalBrowserArgs`
unless there's a concrete reason — don't disable a security control by default.

---

### [LOW] CI grants write/attestation permissions to the whole workflow, including PR builds
**Where:** `.github/workflows/ci.yml:9-12` (top-level `permissions: contents:write,
id-token:write, attestations:write`), while the workflow also runs on
`pull_request` (`:7`). Only the tag-gated release steps (`:37-45`) need write.
**Verified.**

**Risk:** untrusted-PR build/test steps run under a broader token than they need
(least-privilege miss).

**Bounded by:** forked-PR runs get a read-only `GITHUB_TOKEN` regardless, and the
workflow uses no secrets — so real exposure is small; mostly hygiene.

**Fix:** set `permissions: contents: read` at the top, and elevate
(`contents: write`, `id-token: write`, `attestations: write`) only on the release
job via job-level `permissions`.

---

## Done well — do not regress

Verified in the code; these are the reason the review is clean:

- **Secrets:** none in the working tree or in `git log --all` (pattern + `-S`
  scan) — only placeholder UI strings (`sk-ant-…`, `ghp_…`). No `.env`/keys ever
  committed.
- **Secrets at rest:** API keys go to the **OS keychain** via `keyring`
  (`secrets.rs`), behind a strict `KNOWN_KEYS` allowlist; the webview can only ask
  `present()`, never read them. The custom local-model key is URL-bound
  (`local_chat.rs:60-79`) so it can't be sent to a different server.
- **No command injection:** every `Command::new` passes untrusted data as separate
  args; the two `powershell -Command` builders interpolate only a bounded `u32` or
  read via `$env:` rather than string-building; OCR/snip use `-File` with path args.
- **No TLS downgrade:** no `danger_accept_invalid_certs` anywhere; `net.rs` forces
  https (except loopback), caps body sizes, and rejects `user:password@` URLs.
- **Config edits** (`config_file.rs`, `hooks.rs`): fingerprint-guarded, dated backup
  first, atomic write-and-rename — never silently clobbers the user's `settings.json`
  or other tools' hooks.
- **File handling** (`files.rs`): drag-drop paths are good-once with a 2-min TTL;
  open/save enforce name + extension allowlists (path-traversal guarded).
- **Tauri lockdown (verified):** production **CSP** is strict —
  `script-src 'self'` (no `unsafe-inline`), `connect-src` limited to self/ipc +
  ElevenLabs WSS. **Capabilities** are minimal — `core:default` + `autostart:default`
  only, no shell/fs/http plugins, `withGlobalTauri: false`, no
  `dangerousRemoteDomainIpcAccess`.
- **No telemetry.** Update check is notify-only against GitHub Releases over TLS;
  the Tauri auto-updater is **not** enabled (no updater endpoint/pubkey to
  misconfigure).

---

## Coverage — what to verify, and what wasn't audited line-by-line

1. **Named-pipe DACL:** the "same-user only" assumption relies on tokio
   `ServerOptions`' default security descriptor, which isn't set explicitly — worth
   confirming empirically (ties to the pipe Low). If you add the explicit DACL in
   the fix, this is moot.
2. **Linux build:** the relay/server code read is `#[cfg(windows)]`; the
   `$XDG_RUNTIME_DIR/cue.sock` path and its `SO_PEERCRED` peer check are not
   present/verified. Flag if a Linux build ships.
3. **Frontend DOM rendering** (`src/**` TypeScript): CSP blocks script injection,
   but spoofed hook-event **text** (the pipe Low) can still be displayed — not a
   full XSS pass of how the island renders payloads.
4. **Grepped, not line-audited:** `github.rs`, `phone.rs`, `claude.rs`,
   `claude_cli.rs`, `integrations.rs`, `reply.rs`, `normalize.rs` — endpoints are
   TLS and keys come from the keychain, but header/token-logging edge cases weren't
   each read.
5. **Git history:** pattern/`-S` scan across all revisions found only placeholders;
   a dedicated entropy scanner (e.g. gitleaks) would raise "clean" to "certain."

---

## How to action this

Fixes go **through Dev 1** (currently on a perf branch) — do not land code from
this review directly. Suggested order: the **Medium** (voice gating) first, then
the pipe SID check (small, you already have `client_pid`), then CI permissions
(one-line hygiene), then installer signing (needs a cert / SignPath setup).
