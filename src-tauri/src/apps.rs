// Things Cue's voice commands do on this PC: play a song, open an app, lock
// the screen. Windows only.

use std::process::{Command, Stdio};
use std::time::Duration;

/// The first video on a YouTube results page: (id, title).
pub fn first_video(html: &str) -> Option<(String, String)> {
    let at = html.find("\"videoId\":\"")? + 11;
    let id: String = html.get(at..at + 11)?.to_string();
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return None;
    }
    let title = html[at..]
        .find("\"title\":{\"runs\":[{\"text\":\"")
        .map(|i| at + i + 26)
        .and_then(|s| html[s..].find('"').map(|e| html[s..s + e].to_string()))
        .unwrap_or_default();
    Some((id, title))
}

/// Cue's "play X by Y": the top YouTube result in the browser, or the song
/// in the Apple Music app (found through the public iTunes search). Says what
/// it found.
#[tauri::command]
pub async fn play_song(query: String, apple: bool, country: String) -> Result<String, String> {
    let query: String = query.chars().take(200).collect();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36")
        .build()
        .map_err(|e| e.to_string())?;
    if apple {
        let country = if country.len() == 2 && country.chars().all(|c| c.is_ascii_alphabetic()) { country.to_lowercase() } else { "us".into() };
        let j: serde_json::Value = client
            .get("https://itunes.apple.com/search")
            .query(&[("term", query.as_str()), ("entity", "song"), ("limit", "1"), ("country", country.as_str())])
            .send()
            .await
            .map_err(|_| "Can't reach Apple Music.".to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        let song = &j["results"][0];
        let url = song["trackViewUrl"].as_str().unwrap_or_default();
        // Only Apple's own song pages, opened in the app.
        let Some(rest) = url.strip_prefix("https://music.apple.com/") else { return Err(format!("Apple Music has no song called {query}.")) };
        crate::platform::open_url(&format!("musics://music.apple.com/{rest}"));
        return Ok(format!("{} by {}", song["trackName"].as_str().unwrap_or(&query), song["artistName"].as_str().unwrap_or("")));
    }
    let html = client
        .get("https://www.youtube.com/results")
        .query(&[("search_query", query.as_str())])
        .header("Accept-Language", "en")
        .send()
        .await
        .map_err(|_| "Can't reach YouTube.".to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let Some((id, title)) = first_video(&html) else { return Err(format!("YouTube found nothing for {query}.")) };
    crate::platform::open_url(&format!("https://www.youtube.com/watch?v={id}"));
    crate::log::line(format!("apps: playing {id} on YouTube"));
    Ok(if title.is_empty() { query } else { title })
}

/// Lower-case letters and digits only: "Telegram Desktop" → "telegramdesktop".
fn squash(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// The best Start menu entry for a spoken name: exact, then starts with, then
/// contains (shortest wins, so "Spotify" beats "Spotify Uninstall").
pub fn best_app<'a>(apps: &'a [(String, String)], name: &str) -> Option<&'a (String, String)> {
    let want = squash(name.trim_start_matches("the ").trim_end_matches(" app"));
    if want.is_empty() {
        return None;
    }
    let skip = |n: &str| n.contains("uninstall") || n.contains("readme") || n.contains("help");
    let pick = |f: &dyn Fn(&str) -> bool| {
        apps.iter().filter(|(n, _)| {
            let n = squash(n);
            !skip(&n) && f(&n)
        }).min_by_key(|(n, _)| n.len())
    };
    pick(&|n| n == want).or_else(|| pick(&|n| n.starts_with(&want))).or_else(|| pick(&|n| n.contains(&want)))
}

static APPS: std::sync::Mutex<Vec<(String, String)>> = std::sync::Mutex::new(Vec::new());

/// Every app in the Start menu, desktop and Store, as (name, AppID).
fn start_apps() -> Vec<(String, String)> {
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", "Get-StartApps | ForEach-Object { $_.Name + [char]9 + $_.AppID }"])
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    crate::platform::no_console(&mut cmd);
    let out = cmd.output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    out.lines().filter_map(|l| l.split_once('\t')).map(|(n, id)| (n.trim().to_string(), id.trim().to_string())).collect()
}

/// The agent's "open an app": launches an installed app by name. Never a web search.
#[tauri::command]
pub async fn open_app(name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let found = {
            let apps = APPS.lock().unwrap().clone();
            best_app(&apps, &name).cloned()
        };
        // Not in the cached list: the list may be stale (a new install), read it again.
        let found = found.or_else(|| {
            let fresh = start_apps();
            let hit = best_app(&fresh, &name).cloned();
            *APPS.lock().unwrap() = fresh;
            hit
        });
        let Some((app, id)) = found else { return Err(format!("No app called {name} is installed.")) };
        let mut cmd = Command::new("explorer.exe");
        cmd.arg(format!("shell:AppsFolder\\{id}"));
        cmd.spawn().map_err(|e| e.to_string())?;
        crate::log::line(format!("apps: opened app {app}"));
        Ok(app)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Locks the PC, like Win+L.
#[tauri::command]
pub fn lock_screen() -> Result<(), String> {
    let mut cmd = Command::new("rundll32.exe");
    cmd.arg("user32.dll,LockWorkStation");
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_youtube_result_is_picked() {
        let html = r#"x "videoId":"abc-DEF_123","thumbnail":{},"title":{"runs":[{"text":"Drake - Solar Eclipse"}]} "videoId":"zzzzzzzzzzz""#;
        assert_eq!(first_video(html), Some(("abc-DEF_123".into(), "Drake - Solar Eclipse".into())));
        assert_eq!(first_video(r#""videoId":"bad id!!!!!!""#), None);
        assert_eq!(first_video("nothing"), None);
    }

    #[test]
    fn apps_are_found_by_spoken_name() {
        let apps: Vec<(String, String)> = [
            ("Telegram Desktop", "tg"), ("Spotify", "sp"), ("Uninstall Spotify", "un"),
            ("Notepad", "np"), ("Notepad++", "npp"), ("Opera GX Browser", "gx"), ("Opera Browser", "op"),
        ].iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
        let id = |n: &str| best_app(&apps, n).map(|x| x.1.as_str());
        assert_eq!(id("Telegram"), Some("tg"));
        assert_eq!(id("spotify"), Some("sp"));
        assert_eq!(id("notepad"), Some("np"));
        assert_eq!(id("the opera app"), Some("op"));
        assert_eq!(id("Solar Eclipse by Drake"), None);
        assert_eq!(id(""), None);
    }
}
