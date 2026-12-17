// What the notch's smaller moments need from the PC: a lyric sheet for the
// track that is playing, and how many bytes the network adapters have moved.
// The logic that reads them is in src/core/moments.ts.

use std::time::Duration;

// ── Lyrics ───────────────────────────────────────────────────────────────────

const LRCLIB: &str = "https://lrclib.net/api/get";
const LRCLIB_SEARCH: &str = "https://lrclib.net/api/search";

/// The synced lyrics of the search hit whose length is closest to the track's,
/// if one is within a few seconds: a different cut would run off the music.
fn closest(hits: &serde_json::Value, duration: f64) -> Option<String> {
    hits.as_array()?
        .iter()
        .filter_map(|hit| {
            let lrc = hit["syncedLyrics"].as_str().filter(|s| !s.trim().is_empty())?;
            let off = (hit["duration"].as_f64()? - duration).abs();
            (off <= 4.0).then_some((off, lrc.to_string()))
        })
        .min_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, lrc)| lrc)
}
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
    let search = [("track_name", title.clone()), ("artist_name", artist.clone())];
    let mut query = vec![("track_name", title), ("artist_name", artist)];
    if !album.trim().is_empty() {
        query.push(("album_name", album));
    }
    if duration > 0.0 {
        query.push(("duration", format!("{}", duration.round() as u64)));
    }
    let response = client.get(LRCLIB).query(&query).send().await.ok()?;
    if response.status().is_success() {
        let body = crate::net::read_capped(response, LYRICS_LIMIT).await.ok()?;
        let json: serde_json::Value = serde_json::from_slice(&body).ok()?;
        if let Some(lrc) = json["syncedLyrics"].as_str().filter(|s| !s.trim().is_empty()) {
            return Some(lrc.to_string());
        }
    } else if response.status().as_u16() != 404 {
        return None;
    }
    // Not under that exact album or length: the closest version of the song.
    if duration <= 0.0 {
        return None;
    }
    let response = client.get(LRCLIB_SEARCH).query(&search).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let body = crate::net::read_capped(response, 4 * LYRICS_LIMIT).await.ok()?;
    closest(&serde_json::from_slice(&body).ok()?, duration)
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
