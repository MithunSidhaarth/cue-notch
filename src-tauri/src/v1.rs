// What Cue 1.0 needs from the system: text read off the screen, finished
// downloads, saving a made file, the calendar's text, and which speaker or
// earbuds the sound is going to.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

// ── Copy from screen ─────────────────────────────────────────────────────────

#[cfg(windows)]
const SNIP: &str = include_str!("scripts/snip.ps1");
#[cfg(windows)]
const OCR: &str = include_str!("scripts/ocr.ps1");

#[cfg(windows)]
fn powershell(script: &Path, arg: &Path) -> std::io::Result<std::process::Output> {
    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(script)
        .arg(arg)
        .stdin(std::process::Stdio::null());
    crate::platform::no_console(&mut cmd).output()
}

/// The snip, then the words in it. Errors are short codes the page translates.
#[cfg(windows)]
fn snip_and_read() -> Result<String, String> {
    static BUSY: AtomicBool = AtomicBool::new(false);
    if BUSY.swap(true, Ordering::SeqCst) {
        return Err("busy".into());
    }
    let run = || -> Result<String, String> {
        let dir = std::env::temp_dir().join(format!("cue-ocr-{}", std::process::id()));
        std::fs::create_dir_all(&dir).map_err(|_| "failed")?;
        let (snip, ocr, png) = (dir.join("snip.ps1"), dir.join("ocr.ps1"), dir.join("snip.png"));
        std::fs::write(&snip, SNIP).map_err(|_| "failed")?;
        std::fs::write(&ocr, OCR).map_err(|_| "failed")?;
        let _ = std::fs::remove_file(&png);
        let out = powershell(&snip, &png).map_err(|_| "failed")?;
        match out.status.code() {
            Some(0) => {}
            Some(2) => return Err("cancelled".into()),
            _ => {
                crate::log::line(format!("snip failed: {}", String::from_utf8_lossy(&out.stderr)));
                return Err("failed".into());
            }
        }
        let read = powershell(&ocr, &png);
        // The picture can be of anything on the screen: it does not stay behind.
        let _ = std::fs::remove_file(&png);
        let out = read.map_err(|_| "failed")?;
        match out.status.code() {
            Some(0) => {
                let text = String::from_utf8_lossy(&out.stdout).trim_start_matches('\u{feff}').trim().to_string();
                if text.is_empty() { Err("empty".into()) } else { Ok(text) }
            }
            Some(3) => Err("no-ocr".into()),
            _ => {
                crate::log::line(format!("ocr failed: {}", String::from_utf8_lossy(&out.stderr)));
                Err("failed".into())
            }
        }
    };
    let result = run();
    BUSY.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
pub async fn ocr_snip() -> Result<String, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(snip_and_read).await.map_err(|_| "failed".to_string())?;
    #[cfg(not(windows))]
    Err("failed".into())
}

// ── Calendar ─────────────────────────────────────────────────────────────────

/// The calendar behind the saved iCal link, as text. The link itself never
/// reaches the page.
#[tauri::command]
pub async fn calendar_ics() -> Result<Option<String>, String> {
    let Some(url) = crate::secrets::get(crate::integrations::CALENDAR_KEY).and_then(|u| crate::integrations::calendar_url(&u)) else {
        return Ok(None);
    };
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().map_err(|_| "failed")?;
    let response = client.get(&url).send().await.map_err(|_| "offline")?;
    if !response.status().is_success() {
        return Err("refused".into());
    }
    let bytes = crate::net::read_capped(response, 8 * 1024 * 1024).await.map_err(|_| "failed")?;
    Ok(Some(String::from_utf8_lossy(&bytes).into_owned()))
}

// ── Downloads ────────────────────────────────────────────────────────────────

static WATCH: AtomicBool = AtomicBool::new(false);
/// Files the page has been told about, by id: all it can ask to open.
static LANDED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

#[derive(Serialize, Clone)]
pub struct Landed {
    id: usize,
    name: String,
    size: u64,
    /// False for programs and scripts: those are only ever shown in their folder.
    openable: bool,
}

fn downloads_dir() -> Option<PathBuf> {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    Some(PathBuf::from(home).join("Downloads"))
}

fn extension(name: &str) -> String {
    Path::new(name).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// A browser's work in progress, or a file nobody asked for.
fn unfinished(name: &str) -> bool {
    name.starts_with('.') || name.starts_with("~$") || name.eq_ignore_ascii_case("desktop.ini")
        || matches!(extension(name).as_str(), "crdownload" | "part" | "partial" | "tmp" | "download" | "opdownload")
}

/// Opening one of these with a click would run it. An allowlist: anything not
/// known to be a document or media is shown in its folder instead.
fn openable(name: &str) -> bool {
    matches!(
        extension(name).as_str(),
        "pdf" | "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "heic"
            | "txt" | "md" | "csv" | "docx" | "xlsx" | "pptx" | "odt" | "ods" | "odp" | "epub"
            | "mp3" | "wav" | "flac" | "m4a" | "ogg" | "mp4" | "mkv" | "mov" | "webm" | "avi"
    )
}

fn snapshot(dir: &Path) -> HashMap<String, (u64, Option<SystemTime>)> {
    let mut out = HashMap::new();
    let Ok(entries) = std::fs::read_dir(dir) else { return out };
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let name = entry.file_name().to_string_lossy().to_string();
        if meta.is_file() && !unfinished(&name) {
            out.insert(name, (meta.len(), meta.modified().ok()));
        }
    }
    out
}

/// New names whose size held still for one whole poll.
#[derive(Default)]
struct Tracker {
    known: HashMap<String, (u64, Option<SystemTime>)>,
    settling: HashMap<String, u64>,
}

impl Tracker {
    fn step(&mut self, now: HashMap<String, (u64, Option<SystemTime>)>) -> Vec<(String, u64)> {
        let mut done = Vec::new();
        let mut settling = HashMap::new();
        for (name, stamp) in &now {
            if self.known.get(name) == Some(stamp) {
                continue;
            }
            match self.settling.get(name) {
                Some(&size) if size == stamp.0 && size > 0 => done.push((name.clone(), size)),
                _ => {
                    settling.insert(name.clone(), stamp.0);
                }
            }
        }
        self.known.retain(|name, _| now.contains_key(name));
        for (name, stamp) in now {
            if !settling.contains_key(&name) {
                self.known.insert(name, stamp);
            }
        }
        self.settling = settling;
        done
    }
}

pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(dir) = downloads_dir() else { return };
        let mut tracker: Option<Tracker> = None;
        loop {
            std::thread::sleep(Duration::from_secs(2));
            if !WATCH.load(Ordering::Relaxed) {
                tracker = None;
                continue;
            }
            let now = snapshot(&dir);
            let Some(t) = tracker.as_mut() else {
                // What is already there is not news.
                tracker = Some(Tracker { known: now, settling: HashMap::new() });
                continue;
            };
            let done = t.step(now);
            // A whole folder unzipped at once is not twenty notifications.
            for (name, size) in done.into_iter().take(3) {
                let id = {
                    let mut landed = LANDED.lock().unwrap();
                    landed.push(dir.join(&name));
                    landed.len() - 1
                };
                let openable = openable(&name);
                let _ = app.emit("download-landed", Landed { id, name, size, openable });
            }
        }
    });
    #[cfg(windows)]
    audio_watch::start();
}

#[tauri::command]
pub fn downloads_watch(on: bool) {
    WATCH.store(on, Ordering::Relaxed);
}

#[tauri::command]
pub fn download_open(id: usize, reveal: bool) {
    let Some(path) = LANDED.lock().unwrap().get(id).cloned() else { return };
    if !path.is_file() {
        return;
    }
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let mut cmd = std::process::Command::new("explorer.exe");
    if reveal || !openable(&name) {
        cmd.arg("/select,");
    }
    let _ = cmd.arg(path).spawn();
}

// ── Saving what Cue made (Fit to upload, Lyric clip) ─────────────────────────

/// A plain file name with one of the extensions Cue makes, or nothing.
fn safe_name(name: &str) -> Option<String> {
    let clean: String = name.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { ' ' } else { c }).collect();
    let clean = clean.trim().trim_matches('.').trim();
    let ext = extension(clean);
    if clean.is_empty() || !matches!(ext.as_str(), "jpg" | "png" | "pdf" | "mp4" | "webm") {
        return None;
    }
    let stem: String = Path::new(clean).file_stem()?.to_string_lossy().chars().take(120).collect();
    Some(format!("{}.{ext}", stem.trim()))
}

fn free_path(dir: &Path, name: &str) -> PathBuf {
    let ext = extension(name);
    let stem = Path::new(name).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let mut path = dir.join(name);
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stem} ({n}).{ext}"));
        n += 1;
    }
    path
}

/// Writes the bytes into Downloads under a free name and shows the file there.
/// Returns the name it got.
#[tauri::command]
pub async fn save_made_file(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let name = request.headers().get("x-file-name").and_then(|v| v.to_str().ok()).map(percent_decode);
    let name = name.as_deref().and_then(safe_name).ok_or("bad name")?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("no bytes".into()) };
    let dir = downloads_dir().ok_or("no Downloads folder")?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = free_path(&dir, &name);
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|e| e.to_string())?;
    std::io::Write::write_all(&mut file, bytes).map_err(|e| e.to_string())?;
    drop(file);
    let _ = std::process::Command::new("explorer.exe").arg("/select,").arg(&path).spawn();
    Ok(path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or(name))
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            if let Some(v) = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

// ── Earbuds ──────────────────────────────────────────────────────────────────

#[derive(Serialize, Clone)]
pub struct AudioDevice {
    name: String,
    battery: Option<u8>,
}

static AUDIO_APP: Mutex<Option<AppHandle>> = Mutex::new(None);

pub fn remember(app: &AppHandle) {
    *AUDIO_APP.lock().unwrap() = Some(app.clone());
}

#[cfg(windows)]
mod audio_watch {
    use super::*;
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ};

    fn default_output() -> Option<String> {
        unsafe {
            let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let device = devices.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
            let store = device.OpenPropertyStore(STGM_READ).ok()?;
            let value = store.GetValue(&PKEY_Device_FriendlyName).ok()?;
            let name = value.to_string();
            (!name.is_empty()).then_some(name)
        }
    }

    /// The charge Windows last heard from a Bluetooth device with this name.
    fn battery(name: &str) -> Option<u8> {
        let script = "$n=$env:CUE_DEVICE; Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like 'BTH*' -and $_.FriendlyName -and $_.FriendlyName.StartsWith($n) } | ForEach-Object { (Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue).Data } | Where-Object { $_ -ne $null } | Select-Object -First 1";
        let mut cmd = std::process::Command::new("powershell.exe");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", script]).env("CUE_DEVICE", name).stdin(std::process::Stdio::null());
        let out = crate::platform::no_console(&mut cmd).output().ok()?;
        String::from_utf8_lossy(&out.stdout).trim().parse::<u8>().ok().filter(|p| *p <= 100)
    }

    pub fn start() {
        std::thread::spawn(|| {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            }
            let mut last: Option<String> = None;
            loop {
                std::thread::sleep(Duration::from_secs(3));
                let Some(full) = default_output() else { continue };
                let before = last.replace(full.clone());
                // The first reading is where the sound already was.
                let Some(before) = before else { continue };
                if before == full {
                    continue;
                }
                let name = device_name(&full);
                let battery = battery(&name);
                let app = AUDIO_APP.lock().unwrap().clone();
                if let Some(app) = app {
                    let _ = app.emit("audio-device", AudioDevice { name, battery });
                }
            }
        });
    }
}

/// "Headphones (WH-1000XM4)" → "WH-1000XM4"; a name with no brackets stays.
#[cfg_attr(not(windows), allow(dead_code))]
fn device_name(full: &str) -> String {
    match (full.find('('), full.rfind(')')) {
        (Some(a), Some(b)) if b > a + 1 => full[a + 1..b].trim().to_string(),
        _ => full.trim().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(entries: &[(&str, u64)]) -> HashMap<String, (u64, Option<SystemTime>)> {
        entries.iter().map(|(n, s)| (n.to_string(), (*s, None))).collect()
    }

    #[test]
    fn a_download_lands_once_its_size_holds() {
        let mut t = Tracker { known: at(&[("old.pdf", 5)]), ..Default::default() };
        assert!(t.step(at(&[("old.pdf", 5), ("new.pdf", 10)])).is_empty());
        assert!(t.step(at(&[("old.pdf", 5), ("new.pdf", 20)])).is_empty());
        assert_eq!(t.step(at(&[("old.pdf", 5), ("new.pdf", 20)])), vec![("new.pdf".to_string(), 20)]);
        assert!(t.step(at(&[("old.pdf", 5), ("new.pdf", 20)])).is_empty());
    }

    #[test]
    fn programs_are_never_openable() {
        for n in ["setup.exe", "a.msi", "run.bat", "x.ps1", "y.lnk", "z.scr", "w.js", "page.html", "noext"] {
            assert!(!openable(n), "{n}");
        }
        assert!(openable("Hall Ticket.PDF"));
    }

    #[test]
    fn made_files_cannot_leave_downloads() {
        assert!(!safe_name("..\\..\\evil.pdf").unwrap().contains('\\'));
        assert!(!safe_name("../../a.pdf").unwrap().contains('/'));
        assert!(safe_name("run.exe").is_none());
        assert_eq!(safe_name("photo 200kb.jpg").as_deref(), Some("photo 200kb.jpg"));
    }

    #[test]
    fn device_names_lose_their_prefix() {
        assert_eq!(device_name("Headphones (WH-1000XM4)"), "WH-1000XM4");
        assert_eq!(device_name("Speakers"), "Speakers");
    }
}
