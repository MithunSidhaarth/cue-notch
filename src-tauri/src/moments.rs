// What the notch's smaller moments need from the PC: a lyric sheet for the
// track that is playing, and how many bytes the network adapters have moved.
// The logic that reads them is in src/core/moments.ts.

use std::time::Duration;

// ── Lyrics ───────────────────────────────────────────────────────────────────

const LRCLIB: &str = "https://lrclib.net/api/get";
/// A lyric sheet is a few kilobytes; nothing bigger is read.
const LYRICS_LIMIT: usize = 256 * 1024;

/// The synced lyrics (LRC) of a track from LRCLIB, a free public database, or
/// None when it has none. Only asked for while the Lyrics switch is on: the
/// title and the artist of what is playing leave the PC for this.
#[tauri::command]
pub async fn lyrics(title: String, artist: String, album: String, duration: f64) -> Option<String> {
    if title.trim().is_empty() {
        return None;
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent(concat!("Cue/", env!("CARGO_PKG_VERSION")))
        .build()
        .ok()?;
    let mut query = vec![("track_name", title), ("artist_name", artist)];
    if !album.trim().is_empty() {
        query.push(("album_name", album));
    }
    if duration > 0.0 {
        query.push(("duration", format!("{}", duration.round() as u64)));
    }
    let response = client.get(LRCLIB).query(&query).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let body = crate::net::read_capped(response, LYRICS_LIMIT).await.ok()?;
    let json: serde_json::Value = serde_json::from_slice(&body).ok()?;
    json["syncedLyrics"].as_str().filter(|s| !s.trim().is_empty()).map(str::to_string)
}

// ── LyricGlow ────────────────────────────────────────────────────────────────

/// LyricGlow, the full-screen lyrics app, answers on this loopback port while it runs.
const LYRICGLOW: &str = "http://127.0.0.1:47821";

fn lyricglow_client() -> Option<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_millis(400))
        .no_proxy()
        .build()
        .ok()
}

/// What LyricGlow is showing: the track, its position, the line being sung with
/// word timings, and the album colours. None when LyricGlow is not running.
/// Nothing leaves the PC: the request goes to 127.0.0.1 only.
#[tauri::command]
pub async fn lyricglow_now() -> Option<serde_json::Value> {
    lyricglow_get("/now", 64 * 1024).await
}

/// Every line of the song LyricGlow has loaded, with word timings, so the page
/// can run the words on its own clock. Asked once per song.
#[tauri::command]
pub async fn lyricglow_lyrics() -> Option<serde_json::Value> {
    lyricglow_get("/lyrics", 1024 * 1024).await
}

async fn lyricglow_get(path: &str, cap: usize) -> Option<serde_json::Value> {
    let response = lyricglow_client()?
        .get(format!("{LYRICGLOW}{path}"))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let body = crate::net::read_capped(response, cap).await.ok()?;
    serde_json::from_slice(&body).ok()
}

/// Brings the LyricGlow window to the front.
#[tauri::command]
pub async fn lyricglow_open() -> bool {
    let Some(client) = lyricglow_client() else {
        return false;
    };
    client
        .get(format!("{LYRICGLOW}/open"))
        .send()
        .await
        .is_ok_and(|r| r.status().is_success())
}

// ── Network ──────────────────────────────────────────────────────────────────

/// Bytes received and sent since boot, summed over the real adapters. The page
/// asks every two seconds while the notch is on screen and turns the
/// difference into a rate.
#[derive(serde::Serialize)]
pub struct NetTotals {
    down: u64,
    up: u64,
}

#[tauri::command]
pub async fn net_totals() -> Option<NetTotals> {
    use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2};
    use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    const LOOPBACK: u32 = 24;
    /// InterfaceAndOperStatusFlags: a physical connector, not a filter or a virtual switch
    /// (those repeat the bytes of the adapter under them).
    const CONNECTOR_PRESENT: u8 = 0b100;
    unsafe {
        let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
        if GetIfTable2(&mut table).is_err() || table.is_null() {
            return None;
        }
        let rows = std::slice::from_raw_parts((*table).Table.as_ptr(), (*table).NumEntries as usize);
        let mut totals = NetTotals { down: 0, up: 0 };
        for row in rows {
            let real = row.InterfaceAndOperStatusFlags._bitfield & CONNECTOR_PRESENT != 0;
            if real && row.Type != LOOPBACK && row.OperStatus == IfOperStatusUp {
                totals.down += row.InOctets;
                totals.up += row.OutOctets;
            }
        }
        FreeMibTable(table as *const _);
        Some(totals)
    }
}

// ── Weather ──────────────────────────────────────────────────────────────────

/// Now and today's high/low for a city, from Open-Meteo (free, no key, no
/// account). Only asked for while the user has typed a city under Settings →
/// Today; the city name is the only thing that leaves the PC.
#[tauri::command]
pub async fn weather(city: String) -> Option<serde_json::Value> {
    let city = city.trim();
    if city.is_empty() || city.len() > 80 {
        return None;
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent(concat!("Cue/", env!("CARGO_PKG_VERSION")))
        .build()
        .ok()?;
    let geo = get_json(&client, "https://geocoding-api.open-meteo.com/v1/search", &[("name", city), ("count", "1")]).await?;
    let place = &geo["results"][0];
    let (lat, lon) = (place["latitude"].as_f64()?, place["longitude"].as_f64()?);
    let (lat, lon) = (format!("{lat:.3}"), format!("{lon:.3}"));
    let w = get_json(
        &client,
        "https://api.open-meteo.com/v1/forecast",
        &[("latitude", &lat), ("longitude", &lon), ("current", "temperature_2m,weather_code,is_day"),
          ("daily", "temperature_2m_max,temperature_2m_min"), ("forecast_days", "1"), ("timezone", "auto")],
    )
    .await?;
    Some(serde_json::json!({
        "place": place["name"],
        "temp": w["current"]["temperature_2m"],
        "code": w["current"]["weather_code"],
        "day": w["current"]["is_day"],
        "high": w["daily"]["temperature_2m_max"][0],
        "low": w["daily"]["temperature_2m_min"][0],
    }))
}

async fn get_json(client: &reqwest::Client, url: &str, query: &[(&str, &str)]) -> Option<serde_json::Value> {
    let response = client.get(url).query(query).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let body = crate::net::read_capped(response, 64 * 1024).await.ok()?;
    serde_json::from_slice(&body).ok()
}

// ── Update check ─────────────────────────────────────────────────────────────

/// The tag of the newest public release ("v0.4.1"), asked for when Settings
/// opens. Nothing about this PC is sent; it is one anonymous GitHub API call.
#[tauri::command]
pub async fn latest_release() -> Option<String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent(concat!("Cue/", env!("CARGO_PKG_VERSION")))
        .build()
        .ok()?;
    let json = get_json(&client, "https://api.github.com/repos/MithunSidhaarth/cue-notch/releases/latest", &[]).await?;
    json["tag_name"].as_str().map(str::to_string)
}
