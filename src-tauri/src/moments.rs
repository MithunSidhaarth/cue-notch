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
/// A video title without its brackets, "| channel" tail and featured artists:
/// "Artist - Song (Official Video) | Label" → "Artist - Song".
fn tidy(text: &str) -> String {
    let mut out = String::new();
    let mut depth = 0usize;
    for c in text.chars() {
        match c {
            '(' | '[' | '【' => depth += 1,
            ')' | ']' | '】' => depth = depth.saturating_sub(1),
            '|' if depth == 0 => break,
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    let mut words: Vec<&str> = out.split_whitespace().collect();
    if let Some(at) = words
        .iter()
        .position(|w| ["feat", "feat.", "ft", "ft.", "featuring"].contains(&w.to_lowercase().as_str()))
    {
        // Up to the dash, if the featured name sits on the artist's side of one.
        let dash = words[at..].iter().position(|w| ["-", "–", "—"].contains(w)).map(|n| at + n);
        words.drain(at..dash.unwrap_or(words.len()));
    }
    words.join(" ")
}

/// Other ways to read what a player reported, for when the plain title and
/// artist find nothing: browsers and YouTube put "Artist - Song" in the title
/// and a channel name ("… - Topic", "…VEVO") in the artist.
fn readings(title: &str, artist: &str) -> Vec<(String, String)> {
    let clean = tidy(title);
    let channel = artist.trim().trim_end_matches(" - Topic").trim_end_matches("VEVO").trim();
    let mut out: Vec<(String, String)> = Vec::new();
    let mut add = |song: &str, by: &str| {
        let pair = (song.trim().to_string(), by.trim().to_string());
        if !pair.0.is_empty() && pair != (title.to_string(), artist.to_string()) && !out.contains(&pair) {
            out.push(pair);
        }
    };
    for dash in [" - ", " – ", " — "] {
        if let Some((left, right)) = clean.split_once(dash) {
            add(right, left);
            add(left, right);
            break;
        }
    }
    add(&clean, &tidy(channel));
    // "Drake, Don Toliver": the database often files the song under the first name alone.
    if let Some(first) = artist.split([',', '&']).next() {
        add(&clean, first);
    }
    out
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
    let search = (title.clone(), artist.clone());
    let mut query = vec![("track_name", title), ("artist_name", artist)];
    if !album.trim().is_empty() {
        query.push(("album_name", album));
    }
    if duration > 0.0 {
        query.push(("duration", format!("{}", duration.round() as u64)));
    }
    // The exact lookup is slow or down now and then; the search below still works.
    if let Ok(response) = client.get(LRCLIB).query(&query).send().await {
        if response.status().is_success() {
            if let Ok(body) = crate::net::read_capped(response, LYRICS_LIMIT).await {
                let json: serde_json::Value = serde_json::from_slice(&body).unwrap_or_default();
                if let Some(lrc) = json["syncedLyrics"].as_str().filter(|s| !s.trim().is_empty()) {
                    return Some(lrc.to_string());
                }
            }
        }
    }
    // Not under that exact album or length: the closest version of the song.
    if duration <= 0.0 {
        return None;
    }
    for (song, by) in std::iter::once(search.clone()).chain(readings(&search.0, &search.1)) {
        let mut query = vec![("track_name", song)];
        if !by.is_empty() {
            query.push(("artist_name", by));
        }
        let Ok(response) = client.get(LRCLIB_SEARCH).query(&query).send().await else { continue };
        if !response.status().is_success() {
            continue;
        }
        // A well-known song has hundreds of versions there: the answer runs past a megabyte.
        let Ok(body) = crate::net::read_capped(response, 16 * LYRICS_LIMIT).await else { continue };
        let Ok(hits) = serde_json::from_slice(&body) else { continue };
        if let Some(lrc) = closest(&hits, duration) {
            return Some(lrc);
        }
    }
    None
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

#[cfg(test)]
mod reading_tests {
    use super::{readings, tidy};

    fn pair(a: &str, b: &str) -> (String, String) {
        (a.into(), b.into())
    }

    #[test]
    fn a_video_title_loses_its_decorations() {
        assert_eq!(tidy("Coldplay - Yellow (Official Video) [4K]"), "Coldplay - Yellow");
        assert_eq!(tidy("Kesariya | Brahmastra | Arijit Singh"), "Kesariya");
        assert_eq!(tidy("Starboy ft. Daft Punk"), "Starboy");
        assert_eq!(tidy("The Weeknd ft. Daft Punk - Starboy"), "The Weeknd - Starboy");
    }

    #[test]
    fn artist_dash_song_is_read_both_ways() {
        let out = readings("Coldplay - Yellow (Official Video)", "ColdplayVEVO");
        assert_eq!(out[0], pair("Yellow", "Coldplay"));
        assert_eq!(out[1], pair("Coldplay", "Yellow"));
    }

    #[test]
    fn a_topic_channel_is_the_artist() {
        assert_eq!(readings("Yellow", "Coldplay - Topic"), vec![pair("Yellow", "Coldplay")]);
    }

    #[test]
    fn two_artists_are_also_tried_as_the_first() {
        assert_eq!(readings("Some Song", "Drake, Don Toliver"), vec![pair("Some Song", "Drake")]);
    }

    #[test]
    fn nothing_new_to_try_for_a_clean_song() {
        assert!(readings("Yellow", "Coldplay").is_empty());
    }
}
